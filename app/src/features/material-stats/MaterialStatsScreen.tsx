import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Calendar, CalendarClock, CalendarDays, Check, ChevronDown } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DatePickerModal,
  PageHeader,
  ScreenScaffold,
  SectionHeader,
} from '@/components/shared';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
} from '@/components/feedback';
import { fetchMaterialStats } from '@/features/material-stats/api';
import {
  MaterialStatsClassicGroups,
  MaterialStatsDayCards,
  MaterialStatsFlowSummary,
} from '@/features/material-stats/MaterialStatsCards';
import { TicketPreviewModal } from '@/features/material-stats/TicketPreviewModal';
import type {
  MaterialDateMode,
  MaterialStatsConfig,
  MaterialStatsData,
  MaterialStatsDisplayRecord,
  MaterialStatsMode,
  MaterialStatsQuery,
} from '@/features/material-stats/types';
import {
  addDays,
  businessMonthStart,
  businessToday,
  calendarMonthStart,
  calendarToday,
  EMPTY_PREFIXES,
  filterRecordsByBusinessRange,
  filterRecordsByCalendarRange,
  groupRecords,
  MATERIAL_MODES,
  mondayOf,
  shortDate,
  summarizeDirection,
  summarizeRecords,
} from '@/features/material-stats/utils';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { normalizeApiError } from '@/services/api';

interface BusinessRange {
  from: string;
  to: string;
}

/** 按页面口径过滤并重算汇总，兼容旧后端按自然日窗口返回的多余记录。 */
function applyRange(
  data: MaterialStatsData,
  range: BusinessRange,
  businessDate: boolean,
): MaterialStatsData {
  const records = businessDate
    ? filterRecordsByBusinessRange(data.records, range.from, range.to)
    : filterRecordsByCalendarRange(data.records, range.from, range.to);
  const summary = summarizeRecords(records);
  return {
    ...data,
    from: range.from,
    to: range.to,
    records,
    ticketCount: summary.ticketCount,
    totalNetMilliTonne: summary.totalNetMilliTonne,
  };
}

export function MaterialStatsScreen({ config }: { config: MaterialStatsConfig }) {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();

  const usesBusinessDate = config.businessDate === true;
  const [mode, setMode] = useState<MaterialStatsMode>('today');
  const [dateMode, setDateMode] = useState<MaterialDateMode>(usesBusinessDate ? 'business' : 'calendar');
  const [partyCode, setPartyCode] = useState('');
  const [from, setFrom] = useState(() => (usesBusinessDate ? businessMonthStart() : calendarMonthStart()));
  const [to, setTo] = useState(() => (usesBusinessDate ? businessToday() : calendarToday()));

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [stats, setStats] = useState<MaterialStatsData | null>(null);

  const [partySheetOpen, setPartySheetOpen] = useState(false);
  const [datePickerTarget, setDatePickerTarget] = useState<'from' | 'to' | null>(null);
  const [previewTicket, setPreviewTicket] = useState<MaterialStatsDisplayRecord | null>(null);

  const requestIdRef = useRef(0);

  const resolveRange = useCallback((): BusinessRange => {
    const today = usesBusinessDate ? businessToday() : calendarToday();
    const monthStart = usesBusinessDate ? businessMonthStart() : calendarMonthStart();
    return mode === 'today'
      ? { from: today, to: today }
      : mode === 'week'
        ? { from: mondayOf(today), to: today }
        : mode === 'month'
          ? { from: monthStart, to: today }
          : { from, to };
  }, [mode, from, to, usesBusinessDate]);

  const buildQuery = useCallback((): MaterialStatsQuery => {
    const range = resolveRange();
    const query: MaterialStatsQuery = {
      period: 'range',
      from: range.from,
      // 旧后端按自然日窗口取数，多取一天后再按业务日过滤，保证 03:00 边界一致。
      to: addDays(range.to, 1),
    };
    if (config.direction) {
      query.direction = config.direction;
    }
    if (config.materialCodes?.length) {
      query.materialCodes = config.materialCodes.join(',');
    }
    if (config.excludeMaterialCodes?.length) {
      query.excludeMaterialCodes = config.excludeMaterialCodes.join(',');
    }
    if (partyCode) {
      query.partyCode = partyCode;
    }
    return query;
  }, [resolveRange, config, partyCode]);

  /**
   * 单一方向页面直接查询；出入库综合页面分别查询再合并，
   * 既保证旧后端也能得到方向，也能按方向分别汇总。
   */
  const loadReport = useCallback(async (): Promise<MaterialStatsData> => {
    const range = resolveRange();
    const query = buildQuery();
    if (config.direction) {
      return applyRange(
        await fetchMaterialStats(query),
        range,
        usesBusinessDate,
      );
    }

    const [inbound, outbound] = await Promise.all([
      fetchMaterialStats({ ...query, direction: 'inbound' }),
      fetchMaterialStats({ ...query, direction: 'outbound' }),
    ]);
    const partyMap = new Map<string, MaterialStatsData['parties'][number]>();
    for (const party of [...inbound.parties, ...outbound.parties]) {
      partyMap.set(party.code, party);
    }
    const dayMap = new Map<string, MaterialStatsData['days'][number]>();
    for (const day of [...inbound.days, ...outbound.days]) {
      const current = dayMap.get(day.date);
      if (current) {
        current.ticketCount += day.ticketCount;
        current.netMilliTonne += day.netMilliTonne;
      } else {
        dayMap.set(day.date, { ...day });
      }
    }
    return applyRange(
      {
        from: range.from,
        to: range.to,
        totalNetMilliTonne: inbound.totalNetMilliTonne + outbound.totalNetMilliTonne,
        ticketCount: inbound.ticketCount + outbound.ticketCount,
        days: [...dayMap.values()],
        records: [
          ...inbound.records.map((record) => ({ ...record, direction: 'inbound' as const })),
          ...outbound.records.map((record) => ({ ...record, direction: 'outbound' as const })),
        ],
        parties: [...partyMap.values()],
      },
      range,
      usesBusinessDate,
    );
  }, [buildQuery, resolveRange, usesBusinessDate, config.direction]);

  const beginLoad = useCallback(() => {
    setLoading(true);
    setError('');
    setStats(null);
  }, []);

  useEffect(() => {
    const reqId = ++requestIdRef.current;
    loadReport()
      .then((data) => {
        if (reqId !== requestIdRef.current) return;
        setStats(data);
        setError('');
      })
      .catch((err) => {
        if (reqId !== requestIdRef.current) return;
        setError(normalizeApiError(err).message);
      })
      .finally(() => {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      });
  }, [loadReport]);

  const handleRefresh = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setRefreshing(true);
    setError('');
    try {
      const data = await loadReport();
      if (reqId !== requestIdRef.current) return;
      setStats(data);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(normalizeApiError(err).message);
    } finally {
      if (reqId === requestIdRef.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [loadReport]);

  const handleModeChange = useCallback(
    (next: MaterialStatsMode) => {
      if (next === mode) return;
      beginLoad();
      setMode(next);
    },
    [mode, beginLoad],
  );

  const handlePartyChange = useCallback(
    (code: string) => {
      setPartySheetOpen(false);
      if (code === partyCode) return;
      beginLoad();
      setPartyCode(code);
    },
    [partyCode, beginLoad],
  );

  const parties = useMemo(() => stats?.parties ?? [], [stats]);
  const selectedParty = useMemo(
    () => parties.find((party) => party.code === partyCode),
    [parties, partyCode],
  );
  const showParty = !selectedParty;

  const emptyTitle = useMemo(
    () => `${EMPTY_PREFIXES[mode]}还没有${config.emptySubject}${config.emptyAction}`,
    [mode, config.emptySubject, config.emptyAction],
  );

  const groups = useMemo(() => {
    if (!stats) return [];
    return groupRecords(
      stats.records,
      usesBusinessDate ? dateMode : 'calendar',
      config.direction,
    );
  }, [stats, dateMode, usesBusinessDate, config.direction]);

  const flowLabel =
    config.direction === 'inbound'
      ? '入库'
      : config.direction === 'outbound'
        ? '出库'
        : '出入库';
  const showInbound = config.direction !== 'outbound';
  const showOutbound = config.direction !== 'inbound';
  const flow = useMemo(
    () => summarizeDirection(stats?.records ?? [], config.direction),
    [stats?.records, config.direction],
  );

  const isCards = config.variant === 'cards';
  const showRecordMaterial = !config.materialCodes || config.materialCodes.length !== 1;

  const toggleDateMode = useCallback(() => {
    setDateMode((prev) => (prev === 'business' ? 'calendar' : 'business'));
  }, []);

  const handleSelectDate = (selected: string) => {
    beginLoad();
    if (datePickerTarget === 'from') {
      setFrom(selected);
      if (selected > to) {
        setTo(selected);
      }
    } else if (datePickerTarget === 'to') {
      setTo(selected);
      if (selected < from) {
        setFrom(selected);
      }
    }
  };

  return (
    <ScreenScaffold
      scroll
      refreshing={refreshing}
      onRefresh={() => void handleRefresh()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader title={config.title} onBack={() => router.back()} />

      {/* 时段切换 */}
      <View className="mb-4 flex-row rounded-xl border border-border bg-surface p-1">
        {MATERIAL_MODES.map((item) => {
          const active = mode === item.value;
          const label =
            item.value === 'detail' ? '详细查询' : `${item.label}${flowLabel}`;
          return (
            <Pressable
              key={item.value}
              onPress={() => handleModeChange(item.value)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              className={cn(
                'min-h-[40px] flex-1 items-center justify-center rounded-lg px-2',
                active ? 'bg-brand' : 'active:bg-surface-secondary',
              )}
            >
              <Text
                variant="body-sm"
                tone={active ? 'brand-foreground' : 'secondary'}
                className={cn(active && 'font-semibold')}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* 筛选条件 */}
      <View className="mb-5 overflow-hidden rounded-2xl border border-border bg-surface">
        <Pressable
          onPress={() => setPartySheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`筛选${config.partyLabel}`}
          className="min-h-[52px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
        >
          <Text variant="body-sm" tone="secondary">
            {config.partyLabel}
          </Text>
          <View className="flex-1 flex-row items-center justify-end gap-2 pl-4">
            <Text variant="body" className="font-medium" numberOfLines={1}>
              {selectedParty ? selectedParty.name : `全部${config.partyLabel}`}
            </Text>
            <ChevronDown size={16} color={colors.foregroundTertiary} />
          </View>
        </Pressable>

        {usesBusinessDate ? (
          <>
            <Separator />

            {/* 日期口径与数据量无关，空数据时也要可切换。 */}
            <View className="min-h-[52px] flex-row items-center justify-between px-4 py-3">
              <Text variant="body-sm" tone="secondary">
                日期口径
              </Text>
              <Pressable
                onPress={toggleDateMode}
                accessibilityRole="button"
                accessibilityLabel={
                  dateMode === 'business'
                    ? '当前按业务日期显示，点击切换为自然日期'
                    : '当前按自然日期显示，点击切换为业务日期'
                }
                className="min-h-[36px] flex-row items-center gap-1.5 rounded-full border border-border bg-surface-secondary px-3 active:bg-surface"
              >
                {dateMode === 'business' ? (
                  <CalendarClock size={16} color={colors.foregroundSecondary} />
                ) : (
                  <CalendarDays size={16} color={colors.foregroundSecondary} />
                )}
                <Text variant="caption" tone="secondary" className="font-medium">
                  {dateMode === 'business' ? '业务日期' : '自然日期'}
                </Text>
              </Pressable>
            </View>
          </>
        ) : null}

        {mode === 'detail' ? (
          <>
            <Separator />
            <View className="flex-row items-center">
              <Pressable
                onPress={() => setDatePickerTarget('from')}
                accessibilityRole="button"
                accessibilityLabel="选择开始日期"
                className="min-h-[56px] flex-1 flex-row items-center justify-between px-4 py-2.5 active:bg-surface-secondary"
              >
                <View>
                  <Text variant="caption" tone="secondary">
                    开始日期
                  </Text>
                  <Text variant="body-sm" tabular className="mt-0.5 font-medium">
                    {shortDate(from)}
                  </Text>
                </View>
                <Calendar size={16} color={colors.foregroundTertiary} />
              </Pressable>

              <View className="h-8 w-px bg-border" />

              <Pressable
                onPress={() => setDatePickerTarget('to')}
                accessibilityRole="button"
                accessibilityLabel="选择结束日期"
                className="min-h-[56px] flex-1 flex-row items-center justify-between px-4 py-2.5 active:bg-surface-secondary"
              >
                <View>
                  <Text variant="caption" tone="secondary">
                    结束日期
                  </Text>
                  <Text variant="body-sm" tabular className="mt-0.5 font-medium">
                    {shortDate(to)}
                  </Text>
                </View>
                <Calendar size={16} color={colors.foregroundTertiary} />
              </Pressable>
            </View>
          </>
        ) : null}
      </View>

      {loading && !stats ? (
        <LoadingState message={`正在加载${config.title}...`} />
      ) : error && !stats ? (
        <ErrorState message={error} onRetry={() => void handleRefresh()} />
      ) : stats ? (
        <>
          {stats.ticketCount === 0 ? (
            <EmptyState
              title={emptyTitle}
              description="可切换其他时段或调整筛选条件。"
            />
          ) : (
            <View>
              <MaterialStatsFlowSummary
                inbound={flow.inbound}
                outbound={flow.outbound}
                showInbound={showInbound}
                showOutbound={showOutbound}
              />
              <SectionHeader title="单据明细" />
              {isCards ? (
                <MaterialStatsDayCards
                  groups={groups}
                  showParty={showParty}
                  showMaterial={showRecordMaterial}
                  showInbound={showInbound}
                  showOutbound={showOutbound}
                  direction={config.direction}
                  onOpenTicket={config.ticketPreview ? setPreviewTicket : undefined}
                />
              ) : (
                <MaterialStatsClassicGroups
                  groups={groups}
                  showParty={showParty}
                  showInbound={showInbound}
                  showOutbound={showOutbound}
                  direction={config.direction}
                />
              )}
            </View>
          )}
        </>
      ) : null}

      {/* 供收方选择抽屉 */}
      <BottomSheetModal
        visible={partySheetOpen}
        title={`选择${config.partyLabel}`}
        onClose={() => setPartySheetOpen(false)}
      >
        <View className="overflow-hidden rounded-2xl border border-border bg-surface">
          <Pressable
            onPress={() => handlePartyChange('')}
            accessibilityRole="button"
            className="min-h-[48px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
          >
            <Text variant="body" className={!partyCode ? 'font-semibold text-brand-text' : undefined}>
              全部{config.partyLabel}
            </Text>
            {!partyCode ? <Check size={18} color={colors.brandText} /> : null}
          </Pressable>
          {parties.map((party) => {
            const selected = party.code === partyCode;
            return (
              <React.Fragment key={party.code}>
                <Separator />
                <Pressable
                  onPress={() => handlePartyChange(party.code)}
                  accessibilityRole="button"
                  className="min-h-[48px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
                >
                  <Text
                    variant="body"
                    className={cn('flex-1 pr-3', selected && 'font-semibold text-brand-text')}
                  >
                    {party.name}
                  </Text>
                  {selected ? <Check size={18} color={colors.brandText} /> : null}
                </Pressable>
              </React.Fragment>
            );
          })}
        </View>
      </BottomSheetModal>

      {/* 日期选择弹窗 */}
      <DatePickerModal
        visible={datePickerTarget !== null}
        title={datePickerTarget === 'from' ? '选择开始日期' : '选择结束日期'}
        value={datePickerTarget === 'from' ? from : to}
        onSelect={handleSelectDate}
        onClose={() => setDatePickerTarget(null)}
      />

      {/* 过磅单预览 */}
      <TicketPreviewModal
        visible={Boolean(previewTicket)}
        siteCode={previewTicket?.siteCode ?? ''}
        ticketNo={previewTicket?.ticketNo ?? ''}
        onClose={() => setPreviewTicket(null)}
      />
    </ScreenScaffold>
  );
}
