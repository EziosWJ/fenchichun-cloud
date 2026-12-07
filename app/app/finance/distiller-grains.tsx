import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Calendar, Check, ChevronDown, ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Separator, Text } from '@/components/ui';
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
  DistillerGrainsDayGroup,
  DistillerGrainsMode,
  DistillerGrainsQuery,
  DistillerGrainsStats,
} from '@/features/distiller-grains/types';
import {
  buildDayRows,
  buildWeekRows,
  DISTILLER_MODES,
  EMPTY_TEXTS,
  firstOfMonth,
  formatDistillerTonnes,
  groupRecords,
  localDate,
  MODE_UNITS,
  rangeText,
  shortDate,
  SUMMARY_LABELS,
} from '@/features/distiller-grains/utils';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { normalizeApiError } from '@/services/api';

export default function DistillerGrainsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();

  const [mode, setMode] = useState<DistillerGrainsMode>('today');
  const [customerCode, setCustomerCode] = useState('');
  const [from, setFrom] = useState(() => firstOfMonth());
  const [to, setTo] = useState(() => localDate());

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [stats, setStats] = useState<DistillerGrainsStats | null>(null);

  const [customerSheetOpen, setCustomerSheetOpen] = useState(false);
  const [datePickerTarget, setDatePickerTarget] = useState<'from' | 'to' | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailTitle, setDetailTitle] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailTotal, setDetailTotal] = useState('0.00');
  const [detailCount, setDetailCount] = useState(0);
  const [detailGroups, setDetailGroups] = useState<DistillerGrainsDayGroup[]>([]);

  const requestIdRef = useRef(0);
  const detailRequestIdRef = useRef(0);

  const loadStats = useCallback(
    async (isRefresh = false) => {
      const reqId = ++requestIdRef.current;
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError('');

      const query: DistillerGrainsQuery = {
        period: mode === 'detail' ? 'range' : mode,
      };
      if (customerCode) {
        query.customerCode = customerCode;
      }
      if (mode === 'detail') {
        query.from = from;
        query.to = to;
      }

      try {
        const data = await fetchDistillerGrainsStats(query);
        if (reqId !== requestIdRef.current) return;
        setStats(data);
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        setError(normalizeApiError(err).message);
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [mode, customerCode, from, to],
  );

  useEffect(() => {
    const reqId = ++requestIdRef.current;
    const query: DistillerGrainsQuery = {
      period: mode === 'detail' ? 'range' : mode,
    };
    if (customerCode) {
      query.customerCode = customerCode;
    }
    if (mode === 'detail') {
      query.from = from;
      query.to = to;
    }

    fetchDistillerGrainsStats(query)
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
  }, [mode, customerCode, from, to]);

  const customers = useMemo(() => stats?.customers ?? [], [stats]);
  const selectedCustomer = useMemo(
    () => customers.find((c) => c.code === customerCode),
    [customers, customerCode],
  );
  const showCustomer = !selectedCustomer;
  const unit = MODE_UNITS[mode];

  const dateText = useMemo(() => {
    if (!stats) return '';
    return mode === 'today' ? shortDate(stats.from) : rangeText(stats.from, stats.to);
  }, [stats, mode]);

  const rows = useMemo(() => {
    if (!stats) return [];
    if (unit === 'week') return buildDayRows(stats.days);
    if (unit === 'month') return buildWeekRows(stats.days, stats.from, stats.to);
    return [];
  }, [stats, unit]);

  const groups = useMemo(() => {
    if (!stats || unit !== 'day') return [];
    return groupRecords(stats.records);
  }, [stats, unit]);

  const openDrilldown = useCallback(
    async (start: string, end: string, label: string) => {
      if (!start) return;
      const reqId = ++detailRequestIdRef.current;
      setDetailOpen(true);
      setDetailTitle(`${label}出库明细`);
      setDetailLoading(true);
      setDetailError('');
      setDetailTotal('0.00');
      setDetailCount(0);
      setDetailGroups([]);

      try {
        const data = await fetchDistillerGrainsStats({
          period: 'range',
          from: start,
          to: end,
          ...(customerCode ? { customerCode } : {}),
        });
        if (reqId !== detailRequestIdRef.current) return;
        setDetailTotal(formatDistillerTonnes(data.totalNetMilliTonne));
        setDetailCount(data.ticketCount);
        setDetailGroups(groupRecords(data.records));
      } catch (err) {
        if (reqId !== detailRequestIdRef.current) return;
        setDetailError(normalizeApiError(err).message);
      } finally {
        if (reqId === detailRequestIdRef.current) {
          setDetailLoading(false);
        }
      }
    },
    [customerCode],
  );

  const handleSelectDate = (selected: string) => {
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
      onRefresh={() => void loadStats(true)}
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
              onPress={() => setMode(item.value)}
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
        <ErrorState message={error} onRetry={() => void loadStats(false)} />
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
          ) : unit === 'week' || unit === 'month' ? (
            <View>
              <SectionHeader
                title={unit === 'week' ? '每日汇总' : '每周汇总'}
                description={unit === 'week' ? '点击某一天查看每车明细' : '点击某一周查看每车明细'}
              />
              <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                {rows.map((row, index) => (
                  <React.Fragment key={row.key}>
                    {index > 0 ? <Separator /> : null}
                    <Pressable
                      onPress={() => void openDrilldown(row.start, row.end, row.label)}
                      accessibilityRole="button"
                      className="min-h-[60px] flex-row items-center justify-between gap-3 px-4 py-3 active:bg-surface-secondary"
                    >
                      <View className="flex-1">
                        <Text variant="body-strong">{row.label}</Text>
                        <Text variant="caption" tone="secondary" tabular className="mt-0.5">
                          {row.meta}
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-2">
                        <View className="flex-row items-baseline gap-1">
                          <Text variant="title-sm" tabular className="font-semibold">
                            {row.weight}
                          </Text>
                          <Text variant="caption" tone="secondary">
                            吨
                          </Text>
                        </View>
                        <ChevronRight size={16} color={colors.foregroundTertiary} />
                      </View>
                    </Pressable>
                  </React.Fragment>
                ))}
              </View>
            </View>
          ) : (
            <View>
              <SectionHeader title="出库明细" />
              <View className="gap-4">
                {groups.map((group) => (
                  <View key={group.date}>
                    {mode === 'detail' ? (
                      <View className="mb-2 flex-row items-center justify-between px-1">
                        <Text variant="caption" tone="secondary" className="font-medium">
                          {group.label}
                        </Text>
                        <Text variant="caption" tone="secondary" tabular>
                          {group.total} 吨
                        </Text>
                      </View>
                    ) : null}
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
            onPress={() => {
              setCustomerCode('');
              setCustomerSheetOpen(false);
            }}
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
                  onPress={() => {
                    setCustomerCode(item.code);
                    setCustomerSheetOpen(false);
                  }}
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

      {/* 下钻明细抽屉 */}
      <BottomSheetModal
        visible={detailOpen}
        title={detailTitle || '出库明细'}
        subtitle={selectedCustomer ? selectedCustomer.name : undefined}
        onClose={() => setDetailOpen(false)}
        footer={
          <Button
            label="关闭"
            variant="secondary"
            onPress={() => setDetailOpen(false)}
          />
        }
      >
        {detailLoading ? (
          <LoadingState message="正在加载出库明细..." />
        ) : detailError ? (
          <ErrorState message={detailError} />
        ) : (
          <View className="gap-4">
            <View className="flex-row items-baseline justify-between rounded-xl border border-border bg-surface px-4 py-3">
              <View className="flex-row items-baseline gap-1">
                <Text variant="title" tabular className="font-bold text-brand-text">
                  {detailTotal}
                </Text>
                <Text variant="caption" tone="secondary">
                  吨
                </Text>
              </View>
              <Text variant="body-sm" tone="secondary" tabular>
                共 {detailCount} 车
              </Text>
            </View>

            {detailGroups.map((group) => (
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
        )}
      </BottomSheetModal>
    </ScreenScaffold>
  );
}
