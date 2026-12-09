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
  MaterialStatsCardSummary,
  MaterialStatsClassicGroups,
  MaterialStatsDayCards,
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
  formatMaterialTonnes,
  groupRecords,
  inclusiveDays,
  MATERIAL_MODES,
  MODE_LABELS,
  mondayOf,
  rangeText,
  shortDate,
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

  const beginLoad = useCallback(() => {
    setLoading(true);
    setError('');
    setStats(null);
  }, []);

  useEffect(() => {
    const reqId = ++requestIdRef.current;
    const range = resolveRange();
    fetchMaterialStats(buildQuery())
      .then((data) => {
        if (reqId !== requestIdRef.current) return;
        setStats(applyRange(data, range, usesBusinessDate));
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
  }, [buildQuery, resolveRange, usesBusinessDate]);

  const handleRefresh = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    const range = resolveRange();
    setRefreshing(true);
    setError('');
    try {
      const data = await fetchMaterialStats(buildQuery());
      if (reqId !== requestIdRef.current) return;
      setStats(applyRange(data, range, usesBusinessDate));
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(normalizeApiError(err).message);
    } finally {
      if (reqId === requestIdRef.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [buildQuery, resolveRange, usesBusinessDate]);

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

  const dateText = useMemo(() => {
    if (!stats) return '';
    return mode === 'today' ? shortDate(stats.from) : rangeText(stats.from, stats.to);
  }, [stats, mode]);

  const summaryLabel = useMemo(() => {
    if (mode === 'detail') return '所选时段合计';
    const suffix = config.summaryPrefix ? `${config.summaryPrefix}合计` : '合计';
    return `${MODE_LABELS[mode]}${suffix}`;
  }, [mode, config.summaryPrefix]);

  const emptyTitle = useMemo(
    () => `${EMPTY_PREFIXES[mode]}还没有${config.emptySubject}${config.emptyAction}`,
    [mode, config.emptySubject, config.emptyAction],
  );

  const groups = useMemo(() => {
    if (!stats) return [];
    return groupRecords(stats.records, usesBusinessDate ? dateMode : 'calendar');
  }, [stats, dateMode, usesBusinessDate]);

  const isCards = config.variant === 'cards';
  const showRecordMaterial = !config.materialCodes || config.materialCodes.length !== 1;
  const rangeDays = useMemo(
    () => (stats ? inclusiveDays(stats.from, stats.to) : 1),
    [stats],
  );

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
                {item.label}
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
          {/* 汇总卡片 */}
          {isCards ? (
            <MaterialStatsCardSummary
              summaryLabel={summaryLabel}
              dateText={dateText}
              partyName={selectedParty?.name}
              totalNetMilliTonne={stats.totalNetMilliTonne}
              ticketCount={stats.ticketCount}
              days={rangeDays}
              records={stats.records}
            />
          ) : (
            <View className="mb-5 rounded-2xl border border-border bg-surface p-5">
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="body-sm" tone="secondary">
                  {summaryLabel}
                </Text>
                <Text variant="caption" tone="secondary" numberOfLines={1}>
                  {dateText}
                  {selectedParty ? ` · ${selectedParty.name}` : ''}
                </Text>
              </View>
              <View className="mt-3 flex-row items-baseline gap-1.5">
                <Text variant="display" tabular className="font-bold text-brand-text">
                  {formatMaterialTonnes(stats.totalNetMilliTonne)}
                </Text>
                <Text variant="body" tone="secondary">
                  吨
                </Text>
              </View>
              <Text variant="caption" tone="secondary" tabular className="mt-1">
                共 {stats.ticketCount} 车
              </Text>
            </View>
          )}

          {stats.ticketCount === 0 ? (
            <EmptyState
              title={emptyTitle}
              description="可切换其他时段或调整筛选条件。"
            />
          ) : (
            <View>
              <SectionHeader title="单据明细" />
              {isCards ? (
                <MaterialStatsDayCards
                  groups={groups}
                  showParty={showParty}
                  showMaterial={showRecordMaterial}
                  onOpenTicket={config.ticketPreview ? setPreviewTicket : undefined}
                />
              ) : (
                <MaterialStatsClassicGroups groups={groups} showParty={showParty} />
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
