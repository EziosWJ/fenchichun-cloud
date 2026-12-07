import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { Calendar, Check, ChevronDown, Printer } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Separator, Text } from '@/components/ui';
import { BottomSheetModal, DatePickerModal, StatusBadge } from '@/components/shared';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { normalizeApiError } from '@/services/api';
import { fetchOutboundHistory } from './api';
import type { HistoryItemView, HistoryQuery, HistoryRange, HistoryType } from './types';
import {
  filterVisibleHistory,
  formatOutboundWeight,
  getHistoryRangeBounds,
  HISTORY_RANGE_LABELS,
  monthsAgo,
  todayDateOnly,
  toHistoryItemView,
} from './utils';

export interface HistoryTabProps {
  onOpenPrint: (weighingId: number) => void;
}

const HISTORY_TYPES: { key: HistoryType; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'first', label: '首磅' },
  { key: 'second', label: '回磅' },
];

const RANGE_OPTIONS: HistoryRange[] = ['today', '7d', '30d', '3m', 'custom'];
const PAGE_SIZE = 10;

export function HistoryTab({ onOpenPrint }: HistoryTabProps) {
  const colors = useThemeColors();
  const [range, setRange] = useState<HistoryRange>('3m');
  const [historyType, setHistoryType] = useState<HistoryType>('all');
  const [customFrom, setCustomFrom] = useState(() => monthsAgo(3));
  const [customTo, setCustomTo] = useState(() => todayDateOnly());

  const [rangeSheetOpen, setRangeSheetOpen] = useState(false);
  const [datePickerTarget, setDatePickerTarget] = useState<'from' | 'to' | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState<HistoryItemView[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [totalNetText, setTotalNetText] = useState('0.000');

  const requestIdRef = useRef(0);

  const bounds = useMemo(
    () => getHistoryRangeBounds(range, customFrom, customTo),
    [range, customFrom, customTo],
  );

  const loadHistory = useCallback(
    async (reset: boolean, isRefresh = false) => {
      if (!reset && (loading || loadingMore)) return;
      const targetPage = reset ? 1 : page + 1;
      const reqId = reset ? ++requestIdRef.current : requestIdRef.current;

      if (reset) {
        if (isRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
        setError('');
      } else {
        setLoadingMore(true);
      }

      const query: HistoryQuery = {
        page: targetPage,
        pageSize: PAGE_SIZE,
        from: bounds.from,
        to: bounds.to,
      };
      if (historyType !== 'all') {
        query.type = historyType;
      }

      try {
        const result = await fetchOutboundHistory(query);
        if (reqId !== requestIdRef.current) return;
        const mapped = filterVisibleHistory(result.records ?? []).map(toHistoryItemView);
        if (reset) {
          setItems(mapped);
          setTotal(result.total);
          setTotalNetText(formatOutboundWeight(result.totalNetMilliTonne));
          setHasMore(result.hasMore && mapped.length < result.total);
        } else {
          setItems((prev) => {
            const next = [...prev, ...mapped];
            setHasMore(result.hasMore && next.length < result.total);
            return next;
          });
        }
        setPage(targetPage);
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        if (reset) {
          setError(normalizeApiError(err).message);
        }
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    [bounds.from, bounds.to, historyType, loading, loadingMore, page],
  );

  useEffect(() => {
    const reqId = ++requestIdRef.current;
    const query: HistoryQuery = {
      page: 1,
      pageSize: PAGE_SIZE,
      from: bounds.from,
      to: bounds.to,
    };
    if (historyType !== 'all') {
      query.type = historyType;
    }

    fetchOutboundHistory(query)
      .then((result) => {
        if (reqId !== requestIdRef.current) return;
        const mapped = filterVisibleHistory(result.records ?? []).map(toHistoryItemView);
        setItems(mapped);
        setTotal(result.total);
        setTotalNetText(formatOutboundWeight(result.totalNetMilliTonne));
        setHasMore(result.hasMore && mapped.length < result.total);
        setPage(1);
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
          setLoadingMore(false);
        }
      });
  }, [bounds.from, bounds.to, historyType]);

  const handleSelectDate = (selected: string) => {
    if (datePickerTarget === 'from') {
      setCustomFrom(selected);
      if (selected > customTo) setCustomTo(selected);
    } else if (datePickerTarget === 'to') {
      setCustomTo(selected);
      if (selected < customFrom) setCustomFrom(selected);
    }
  };

  const renderItem = ({ item }: { item: HistoryItemView }) => (
    <View className="mb-3 rounded-2xl border border-border bg-surface p-4">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-2">
          <StatusBadge
            label={item.type === 'first' ? '首磅' : '回磅'}
            tone={item.type === 'first' ? 'info' : 'brand'}
          />
          <Text variant="caption" tone="secondary" tabular>
            {item.dateText}
          </Text>
        </View>
        <StatusBadge label={item.statusLabel} tone={item.statusTone} />
      </View>

      <View className="mt-3 flex-row items-center justify-between gap-3">
        <View className="flex-row items-baseline gap-1.5">
          {item.showNetLabel ? (
            <Text variant="caption" tone="secondary">
              净重
            </Text>
          ) : null}
          <Text variant="title" tabular className="font-bold">
            {item.mainText}
          </Text>
          <Text variant="caption" tone="secondary">
            吨
          </Text>
        </View>

        {item.printable ? (
          <Button
            variant="secondary"
            size="sm"
            onPress={() => onOpenPrint(item.id)}
          >
            <View className="flex-row items-center gap-1.5">
              <Printer size={14} color={colors.foreground} />
              <Text variant="body-sm" className="font-semibold">
                打印
              </Text>
            </View>
          </Button>
        ) : null}
      </View>

      {item.infoText ? (
        <Text variant="caption" tone="warning" className="mt-2">
          {item.infoText}
        </Text>
      ) : null}

      {item.type === 'second' ? (
        <>
          <Separator className="my-3" />
          <View className="flex-row items-center">
            <View className="flex-1">
              <Text variant="caption" tone="secondary">
                首磅重量
              </Text>
              <Text variant="body-sm" tabular className="mt-0.5 font-medium">
                {item.firstText} 吨
              </Text>
            </View>
            <View className="h-7 w-px bg-border" />
            <View className="flex-1 pl-4">
              <Text variant="caption" tone="secondary">
                回磅重量
              </Text>
              <Text variant="body-sm" tabular className="mt-0.5 font-medium">
                {item.secondText} 吨
              </Text>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );

  return (
    <View className="flex-1">
      {/* 筛选栏 */}
      <View className="mb-3 flex-row items-center gap-2.5">
        <Pressable
          onPress={() => setRangeSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="选择日期范围"
          className="min-h-[40px] flex-row items-center gap-1.5 rounded-xl border border-border bg-surface px-3 active:bg-surface-secondary"
        >
          <Calendar size={15} color={colors.foregroundSecondary} />
          <Text variant="body-sm" className="font-medium">
            {HISTORY_RANGE_LABELS[range]}
          </Text>
          <ChevronDown size={14} color={colors.foregroundTertiary} />
        </Pressable>

        <View className="flex-1 flex-row rounded-xl border border-border bg-surface p-0.5">
          {HISTORY_TYPES.map((tab) => {
            const active = historyType === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setHistoryType(tab.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                className={cn(
                  'min-h-[36px] flex-1 items-center justify-center rounded-lg',
                  active ? 'bg-brand' : 'active:bg-surface-secondary',
                )}
              >
                <Text
                  variant="caption"
                  tone={active ? 'brand-foreground' : 'secondary'}
                  className={cn(active && 'font-semibold')}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {range === 'custom' ? (
        <View className="mb-3 flex-row overflow-hidden rounded-xl border border-border bg-surface">
          <Pressable
            onPress={() => setDatePickerTarget('from')}
            accessibilityRole="button"
            className="min-h-[48px] flex-1 flex-row items-center justify-between px-3 py-2 active:bg-surface-secondary"
          >
            <View>
              <Text variant="caption" tone="secondary">
                开始
              </Text>
              <Text variant="caption" tabular className="font-medium">
                {customFrom}
              </Text>
            </View>
            <Calendar size={14} color={colors.foregroundTertiary} />
          </Pressable>
          <View className="w-px bg-border" />
          <Pressable
            onPress={() => setDatePickerTarget('to')}
            accessibilityRole="button"
            className="min-h-[48px] flex-1 flex-row items-center justify-between px-3 py-2 active:bg-surface-secondary"
          >
            <View>
              <Text variant="caption" tone="secondary">
                结束
              </Text>
              <Text variant="caption" tabular className="font-medium">
                {customTo}
              </Text>
            </View>
            <Calendar size={14} color={colors.foregroundTertiary} />
          </Pressable>
        </View>
      ) : null}

      {/* 汇总条 */}
      <View className="mb-4 flex-row items-center rounded-2xl border border-border bg-surface px-4 py-3">
        <View className="flex-1">
          <Text variant="caption" tone="secondary">
            总单据数
          </Text>
          <Text variant="title-sm" tabular className="mt-0.5 font-bold">
            {total} 单
          </Text>
        </View>
        <View className="h-8 w-px bg-border" />
        <View className="flex-1 pl-4">
          <Text variant="caption" tone="secondary">
            总净重
          </Text>
          <Text variant="title-sm" tabular className="mt-0.5 font-bold text-brand-text">
            {totalNetText} 吨
          </Text>
        </View>
      </View>

      {loading && items.length === 0 ? (
        <LoadingState message="正在加载过磅历史..." />
      ) : error && items.length === 0 ? (
        <ErrorState message={error} onRetry={() => void loadHistory(true, false)} />
      ) : items.length === 0 ? (
        <EmptyState
          title="暂无过磅记录"
          description="完成首磅、回磅并扫码后，这里会显示厂端正式磅单。"
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          refreshing={refreshing}
          onRefresh={() => void loadHistory(true, true)}
          onEndReached={() => {
            if (hasMore && !loadingMore) {
              void loadHistory(false, false);
            }
          }}
          onEndReachedThreshold={0.2}
          showsVerticalScrollIndicator={false}
          contentContainerClassName="pb-4"
          ListFooterComponent={
            <View className="items-center py-4">
              {loadingMore ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : (
                <Text variant="caption" tone="tertiary">
                  {hasMore ? '上拉加载更多' : '没有更多记录'}
                </Text>
              )}
            </View>
          }
        />
      )}

      {/* 日期范围选择 */}
      <BottomSheetModal
        visible={rangeSheetOpen}
        title="选择日期范围"
        onClose={() => setRangeSheetOpen(false)}
        scrollable={false}
      >
        <View className="overflow-hidden rounded-2xl border border-border bg-surface">
          {RANGE_OPTIONS.map((option, idx) => {
            const selected = option === range;
            return (
              <React.Fragment key={option}>
                {idx > 0 ? <Separator /> : null}
                <Pressable
                  onPress={() => {
                    setRange(option);
                    setRangeSheetOpen(false);
                  }}
                  accessibilityRole="button"
                  className="min-h-[48px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
                >
                  <Text
                    variant="body"
                    className={selected ? 'font-semibold text-brand-text' : undefined}
                  >
                    {HISTORY_RANGE_LABELS[option]}
                  </Text>
                  {selected ? <Check size={18} color={colors.brandText} /> : null}
                </Pressable>
              </React.Fragment>
            );
          })}
        </View>
      </BottomSheetModal>

      <DatePickerModal
        visible={datePickerTarget !== null}
        title={datePickerTarget === 'from' ? '选择开始日期' : '选择结束日期'}
        value={datePickerTarget === 'from' ? customFrom : customTo}
        onSelect={handleSelectDate}
        onClose={() => setDatePickerTarget(null)}
      />
    </View>
  );
}
