import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CalendarClock, CalendarDays, Check, ChevronDown } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  PageHeader,
  PeriodBar,
  ScreenScaffold,
  type PeriodBarValue,
  type PeriodPreset,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  EmptyState,
  ErrorState,
  ListSkeleton,
  OfflineBanner,
} from '@/components/feedback';
import { fetchMaterialStats } from '@/features/material-stats/api';
import {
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
  EMPTY_PREFIXES,
  groupRecords,
  mondayOf,
} from '@/features/material-stats/utils';
import {
  beijingBusinessMonthStart,
  beijingBusinessToday,
  beijingMonthStart,
  beijingToday,
  useBeijingDayKey,
} from '@/features/weighbridge/time';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { normalizeApiError } from '@/services/api';

interface BusinessRange {
  from: string;
  to: string;
}

export function MaterialStatsScreen({ config }: { config: MaterialStatsConfig }) {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const { calendarToday, businessToday: bizToday } = useBeijingDayKey();

  const usesBusinessDate = config.businessDate === true || config.defaultDateMode === 'business';
  const [mode, setMode] = useState<MaterialStatsMode>('today');
  const [dateMode, setDateMode] = useState<MaterialDateMode>(config.defaultDateMode);
  const [partyCode, setPartyCode] = useState('');
  const [from, setFrom] = useState(() =>
    config.defaultDateMode === 'business' ? beijingBusinessMonthStart() : beijingMonthStart(),
  );
  const [to, setTo] = useState(() =>
    config.defaultDateMode === 'business' ? beijingBusinessToday() : beijingToday(),
  );

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [stats, setStats] = useState<MaterialStatsData | null>(null);

  const [partySheetOpen, setPartySheetOpen] = useState(false);
  const [previewTicket, setPreviewTicket] = useState<MaterialStatsDisplayRecord | null>(null);

  const requestIdRef = useRef(0);

  const resolveRange = useCallback((): BusinessRange => {
    const today = dateMode === 'business' ? bizToday : calendarToday;
    const monthStart = `${today.slice(0, 8)}01`;
    return mode === 'today'
      ? { from: today, to: today }
      : mode === 'week'
        ? { from: mondayOf(today), to: today }
        : mode === 'month'
          ? { from: monthStart, to: today }
          : { from, to };
  }, [mode, from, to, dateMode, bizToday, calendarToday]);

  const buildQuery = useCallback((): MaterialStatsQuery => {
    const range = resolveRange();
    const query: MaterialStatsQuery = {
      report: config.report,
      dateMode,
      period: 'range',
      from: range.from,
      to: range.to,
      includeRecords: true,
    };
    if (partyCode) {
      query.partyCode = partyCode;
    }
    return query;
  }, [resolveRange, config.report, dateMode, partyCode]);

  const loadReport = useCallback((): Promise<MaterialStatsData> => {
    return fetchMaterialStats(buildQuery());
  }, [buildQuery]);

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

  const handlePeriodChange = useCallback(
    (next: PeriodBarValue) => {
      const nextMode: MaterialStatsMode = next.preset === 'custom' ? 'detail' : next.preset;
      if (nextMode !== mode) {
        beginLoad();
        setMode(nextMode);
      }
      if (next.preset === 'custom') {
        const rangeChanged = next.startDate !== from || next.endDate !== to;
        if (rangeChanged) {
          if (nextMode === mode) beginLoad();
          setFrom(next.startDate);
          setTo(next.endDate);
        }
      }
    },
    [mode, from, to, beginLoad],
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
      dateMode,
      config.direction,
      stats.days,
    );
  }, [stats, dateMode, config.direction]);

  const showInbound = config.direction !== 'outbound';
  const showOutbound = config.direction !== 'inbound';
  const isCards = config.variant === 'cards';
  const showRecordMaterial = !config.materialCodes || config.materialCodes.length !== 1;

  const toggleDateMode = useCallback(() => {
    beginLoad();
    setDateMode((prev) => (prev === 'business' ? 'calendar' : 'business'));
  }, [beginLoad]);

  const periodPreset: PeriodPreset = mode === 'detail' ? 'custom' : mode;

  return (
    <ScreenScaffold
      branded
      scroll
      refreshing={refreshing}
      onRefresh={() => void handleRefresh()}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title={config.title}
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className="gap-2 pb-2.5">
          <PeriodBar
            tone="navy"
            preset={periodPreset}
            startDate={from}
            endDate={to}
            onChange={handlePeriodChange}
          />
          <View className="flex-row items-center gap-2">
            <Pressable
              onPress={() => setPartySheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`筛选${config.partyLabel}`}
              className="min-h-[38px] flex-1 flex-row items-center justify-between gap-2 rounded-full bg-brand-foreground/15 px-3.5 py-1.5 active:opacity-80"
            >
              <Text
                variant="caption"
                numberOfLines={1}
                style={{ color: colors.onNavySecondary }}
              >
                {config.partyLabel}
              </Text>
              <View className="min-w-0 flex-1 flex-row items-center justify-end gap-1">
                <Text
                  variant="body-sm"
                  numberOfLines={1}
                  className={cn('shrink', selectedParty && 'font-semibold')}
                  style={{ color: selectedParty ? colors.champagne : colors.onNavy }}
                >
                  {selectedParty ? selectedParty.name : `全部${config.partyLabel}`}
                </Text>
                <ChevronDown size={14} color={colors.onNavySecondary} />
              </View>
            </Pressable>

            {usesBusinessDate ? (
              <Pressable
                onPress={toggleDateMode}
                accessibilityRole="button"
                accessibilityLabel={
                  dateMode === 'business'
                    ? '当前按业务日期显示，点击切换为自然日期'
                    : '当前按自然日期显示，点击切换为业务日期'
                }
                className="min-h-[38px] flex-row items-center gap-1.5 rounded-full bg-brand-foreground/15 px-3.5 py-1.5 active:opacity-80"
              >
                {dateMode === 'business' ? (
                  <CalendarClock size={14} color={colors.champagne} />
                ) : (
                  <CalendarDays size={14} color={colors.onNavySecondary} />
                )}
                <Text
                  variant="caption"
                  className="font-medium"
                  style={{
                    color: dateMode === 'business' ? colors.champagne : colors.onNavy,
                  }}
                >
                  {dateMode === 'business' ? '业务日期' : '自然日期'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      }
      banner={isOffline ? <OfflineBanner /> : null}
      contentClassName="pt-3"
    >
      {loading && !stats ? (
        <ListSkeleton count={4} showIcon={false} />
      ) : error && !stats ? (
        <ErrorState message={error} onRetry={() => void handleRefresh()} />
      ) : stats && !stats.dateMode && dateMode === 'calendar' ? (
        <ErrorState
          message="服务端版本较旧，暂不支持自然日口径汇总"
          onRetry={() => void handleRefresh()}
        />
      ) : stats ? (
        <>
          {error ? (
            <View className="mb-3 flex-row items-center justify-between gap-3 rounded-2xl bg-danger-subtle px-4 py-3">
              <Text variant="body-sm" tone="danger" className="flex-1">
                {error}
              </Text>
              <Pressable
                onPress={() => void handleRefresh()}
                accessibilityRole="button"
                className="rounded-full bg-surface px-3 py-1.5 active:bg-surface-secondary"
              >
                <Text variant="caption" tone="danger" className="font-semibold">
                  重试
                </Text>
              </Pressable>
            </View>
          ) : null}
          {stats.ticketCount === 0 ? (
            <EmptyState title={emptyTitle} />
          ) : isCards ? (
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
        </>
      ) : null}

      {/* 供收方选择抽屉 */}
      <BottomSheetModal
        visible={partySheetOpen}
        title={`选择${config.partyLabel}`}
        onClose={() => setPartySheetOpen(false)}
      >
        <View className="overflow-hidden rounded-2xl bg-surface-secondary/60">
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
