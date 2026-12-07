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
import { fetchDistillerGrainsStats } from '@/features/distiller-grains/api';
import type {
  DistillerDateMode,
  DistillerGrainsMode,
  DistillerGrainsQuery,
  DistillerGrainsStats,
} from '@/features/distiller-grains/types';
import {
  addDays,
  businessMonthStart,
  businessToday,
  DISTILLER_MODES,
  EMPTY_TEXTS,
  filterRecordsByBusinessRange,
  formatDistillerTonnes,
  groupRecords,
  mondayOf,
  rangeText,
  shortDate,
  summarizeRecords,
  SUMMARY_LABELS,
} from '@/features/distiller-grains/utils';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { normalizeApiError } from '@/services/api';

interface BusinessRange {
  from: string;
  to: string;
}

/** 统一按业务日区间过滤并重算汇总，兼容旧后端按自然日窗口返回的多余记录。 */
function applyBusinessRange(data: DistillerGrainsStats, range: BusinessRange): DistillerGrainsStats {
  const records = filterRecordsByBusinessRange(data.records, range.from, range.to);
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

export default function DistillerGrainsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();

  const [mode, setMode] = useState<DistillerGrainsMode>('today');
  const [dateMode, setDateMode] = useState<DistillerDateMode>('business');
  const [customerCode, setCustomerCode] = useState('');
  const [from, setFrom] = useState(() => businessMonthStart());
  const [to, setTo] = useState(() => businessToday());

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [stats, setStats] = useState<DistillerGrainsStats | null>(null);

  const [customerSheetOpen, setCustomerSheetOpen] = useState(false);
  const [datePickerTarget, setDatePickerTarget] = useState<'from' | 'to' | null>(null);

  const requestIdRef = useRef(0);

  const resolveRange = useCallback((): BusinessRange => {
    const today = businessToday();
    return mode === 'today'
      ? { from: today, to: today }
      : mode === 'week'
        ? { from: mondayOf(today), to: today }
        : mode === 'month'
          ? { from: `${today.slice(0, 8)}01`, to: today }
          : { from, to };
  }, [mode, from, to]);

  const buildQuery = useCallback((): DistillerGrainsQuery => {
    const range = resolveRange();
    const query: DistillerGrainsQuery = {
      period: 'range',
      from: range.from,
      // 旧后端按自然日窗口取数，多取一天后再按业务日过滤，保证 03:00 边界一致。
      to: addDays(range.to, 1),
    };
    if (customerCode) {
      query.customerCode = customerCode;
    }
    return query;
  }, [resolveRange, customerCode]);

  const beginLoad = useCallback(() => {
    setLoading(true);
    setError('');
    setStats(null);
  }, []);

  useEffect(() => {
    const reqId = ++requestIdRef.current;
    const range = resolveRange();
    fetchDistillerGrainsStats(buildQuery())
      .then((data) => {
        if (reqId !== requestIdRef.current) return;
        setStats(applyBusinessRange(data, range));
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
  }, [buildQuery, resolveRange]);

  const handleRefresh = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    const range = resolveRange();
    setRefreshing(true);
    setError('');
    try {
      const data = await fetchDistillerGrainsStats(buildQuery());
      if (reqId !== requestIdRef.current) return;
      setStats(applyBusinessRange(data, range));
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(normalizeApiError(err).message);
    } finally {
      if (reqId === requestIdRef.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [buildQuery, resolveRange]);

  const handleModeChange = useCallback(
    (next: DistillerGrainsMode) => {
      if (next === mode) return;
      beginLoad();
      setMode(next);
    },
    [mode, beginLoad],
  );

  const handleCustomerChange = useCallback(
    (code: string) => {
      setCustomerSheetOpen(false);
      if (code === customerCode) return;
      beginLoad();
      setCustomerCode(code);
    },
    [customerCode, beginLoad],
  );

  const customers = useMemo(() => stats?.customers ?? [], [stats]);
  const selectedCustomer = useMemo(
    () => customers.find((c) => c.code === customerCode),
    [customers, customerCode],
  );
  const showCustomer = !selectedCustomer;

  const dateText = useMemo(() => {
    if (!stats) return '';
    return mode === 'today' ? shortDate(stats.from) : rangeText(stats.from, stats.to);
  }, [stats, mode]);

  const groups = useMemo(() => {
    if (!stats) return [];
    return groupRecords(stats.records, dateMode);
  }, [stats, dateMode]);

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
      <PageHeader
        title="酒糟统计"
        subtitle="财务专用 · 出库量与明细"
        onBack={() => router.back()}
      />

      {/* 时段切换 */}
      <View className="mb-4 flex-row rounded-xl border border-border bg-surface p-1">
        {DISTILLER_MODES.map((item) => {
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
          onPress={() => setCustomerSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="筛选客户"
          className="min-h-[52px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
        >
          <Text variant="body-sm" tone="secondary">
            客户
          </Text>
          <View className="flex-1 flex-row items-center justify-end gap-2 pl-4">
            <Text variant="body" className="font-medium" numberOfLines={1}>
              {selectedCustomer ? selectedCustomer.name : '全部客户'}
            </Text>
            <ChevronDown size={16} color={colors.foregroundTertiary} />
          </View>
        </Pressable>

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
        <LoadingState message="正在加载酒糟出库统计..." />
      ) : error && !stats ? (
        <ErrorState message={error} onRetry={() => void handleRefresh()} />
      ) : stats ? (
        <>
          {/* 汇总卡片 */}
          <View className="mb-5 rounded-2xl border border-border bg-surface p-5">
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="body-sm" tone="secondary">
                {SUMMARY_LABELS[mode]}
              </Text>
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {dateText}
                {selectedCustomer ? ` · ${selectedCustomer.name}` : ''}
              </Text>
            </View>
            <View className="mt-3 flex-row items-baseline gap-1.5">
              <Text variant="display" tabular className="font-bold text-brand-text">
                {formatDistillerTonnes(stats.totalNetMilliTonne)}
              </Text>
              <Text variant="body" tone="secondary">
                吨
              </Text>
            </View>
            <Text variant="caption" tone="secondary" tabular className="mt-1">
              共 {stats.ticketCount} 车
            </Text>
          </View>

          {stats.ticketCount === 0 ? (
            <EmptyState
              title={EMPTY_TEXTS[mode]}
              description="可切换其他时段或调整客户筛选条件。"
            />
          ) : (
            <View>
              <SectionHeader
                title="出库明细"
                action={
                  <Pressable
                    onPress={toggleDateMode}
                    accessibilityRole="button"
                    accessibilityLabel={
                      dateMode === 'business'
                        ? '当前按业务日期显示，点击切换为自然日期'
                        : '当前按自然日期显示，点击切换为业务日期'
                    }
                    className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface active:bg-surface-secondary"
                  >
                    {dateMode === 'business' ? (
                      <CalendarClock size={20} color={colors.foregroundSecondary} />
                    ) : (
                      <CalendarDays size={20} color={colors.foregroundSecondary} />
                    )}
                  </Pressable>
                }
              />
              <View className="gap-4">
                {groups.map((group) => (
                  <View key={group.date}>
                    <View className="mb-2 flex-row items-center justify-between px-1">
                      <Text variant="caption" tone="secondary" className="font-medium">
                        {group.label}
                      </Text>
                      <Text variant="caption" tone="secondary" tabular>
                        {group.total} 吨
                      </Text>
                    </View>
                    <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                      {group.records.map((record, index) => (
                        <React.Fragment key={record.ticketNo}>
                          {index > 0 ? <Separator /> : null}
                          <View className="flex-row items-center justify-between gap-3 px-4 py-3">
                            <View className="flex-1">
                              <View className="flex-row items-center gap-2.5">
                                <Text variant="caption" tone="secondary" tabular>
                                  {record.time}
                                </Text>
                                <Text variant="body-strong" tabular>
                                  {record.plate}
                                </Text>
                              </View>
                              {showCustomer ? (
                                <Text
                                  variant="caption"
                                  tone="secondary"
                                  className="mt-0.5"
                                  numberOfLines={1}
                                >
                                  {record.customer}
                                </Text>
                              ) : null}
                            </View>
                            <View className="flex-row items-baseline gap-1">
                              <Text variant="body-strong" tabular>
                                {record.weight}
                              </Text>
                              <Text variant="caption" tone="secondary">
                                吨
                              </Text>
                            </View>
                          </View>
                        </React.Fragment>
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            </View>
          )}
        </>
      ) : null}

      {/* 客户选择抽屉 */}
      <BottomSheetModal
        visible={customerSheetOpen}
        title="选择客户"
        onClose={() => setCustomerSheetOpen(false)}
      >
        <View className="overflow-hidden rounded-2xl border border-border bg-surface">
          <Pressable
            onPress={() => handleCustomerChange('')}
            accessibilityRole="button"
            className="min-h-[48px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
          >
            <Text variant="body" className={!customerCode ? 'font-semibold text-brand-text' : undefined}>
              全部客户
            </Text>
            {!customerCode ? <Check size={18} color={colors.brandText} /> : null}
          </Pressable>
          {customers.map((item) => {
            const selected = item.code === customerCode;
            return (
              <React.Fragment key={item.code}>
                <Separator />
                <Pressable
                  onPress={() => handleCustomerChange(item.code)}
                  accessibilityRole="button"
                  className="min-h-[48px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
                >
                  <Text
                    variant="body"
                    className={cn('flex-1 pr-3', selected && 'font-semibold text-brand-text')}
                  >
                    {item.name}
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
    </ScreenScaffold>
  );
}
