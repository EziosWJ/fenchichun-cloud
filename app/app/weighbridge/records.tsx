import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery, type InfiniteData } from '@tanstack/react-query';
import { Calendar, Filter } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, SegmentedControl, Text, cn } from '@/components/ui';
import {
  DatePickerModal,
  PageHeader,
  ScreenScaffold,
  SearchBar,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, OfflineBanner } from '@/components/feedback';
import {
  fetchWeighbridgeMaterials,
  fetchWeighbridgeParties,
  fetchWeighbridgeSites,
  fetchWeighbridgeTickets,
  formatShortDate,
  getPeriodDateRange,
  type WeighbridgePeriodMode,
} from '@/features/weighbridge/api';
import {
  groupTicketsByDay,
  type WeighSlipDayGroup,
} from '@/features/weighbridge/display';
import {
  beijingMonthStart,
  formatMilliTonne2,
  useBeijingDayKey,
} from '@/features/weighbridge/time';
import { WeighSlipRow } from '@/features/weighbridge/WeighSlipRow';
import {
  countActiveFilters,
  WeighbridgeFilterSheet,
  type WeighbridgeFilterValues,
} from '@/features/weighbridge/WeighbridgeFilterSheet';
import { WeighbridgeTicketDetailSheet } from '@/features/weighbridge/WeighbridgeTicketDetailSheet';
import type { PaginatedTicketResult, TicketResult, TicketSummary } from '@/features/weighbridge/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

const MASTER_DATA_STALE_TIME = 5 * 60 * 1000;

const PERIOD_MODES: { value: WeighbridgePeriodMode; label: string }[] = [
  { value: 'today', label: '今天' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'custom', label: '自定义' },
];

function SummaryStrip({
  summary,
  statusFilter,
}: {
  summary: TicketSummary;
  statusFilter?: 'valid' | 'void';
}) {
  if (statusFilter === 'void') {
    return (
      <View className="mb-3 flex-row items-center justify-between rounded-xl border border-border bg-surface px-3.5 py-2.5">
        <Text variant="caption" tone="secondary">
          已作废磅单
        </Text>
        <Text variant="body-sm" tone="danger" tabular className="font-semibold">
          {summary.voidCount} 单
        </Text>
      </View>
    );
  }

  return (
    <View className="mb-3 flex-row items-center rounded-xl border border-border bg-surface px-3 py-2.5">
      <View className="flex-1">
        <Text variant="caption" tone="secondary">
          入厂有效
        </Text>
        <Text variant="body-sm" tabular className="mt-0.5 font-semibold">
          {summary.inbound.count} 车 · {formatMilliTonne2(summary.inbound.netMilliTonne)} 吨
        </Text>
      </View>
      <View className="mx-2.5 h-7 w-px bg-border" />
      <View className="flex-1">
        <Text variant="caption" tone="secondary">
          出厂有效
        </Text>
        <Text variant="body-sm" tabular className="mt-0.5 font-semibold">
          {summary.outbound.count} 车 · {formatMilliTonne2(summary.outbound.netMilliTonne)} 吨
        </Text>
      </View>
      {summary.voidCount > 0 ? (
        <>
          <View className="mx-2.5 h-7 w-px bg-border" />
          <View className="items-end">
            <Text variant="caption" tone="tertiary">
              作废
            </Text>
            <Text variant="body-sm" tone="danger" tabular className="mt-0.5 font-semibold">
              {summary.voidCount}
            </Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

function DateGroupHeader({
  group,
  today,
}: {
  group: WeighSlipDayGroup;
  today: string;
}) {
  const isToday = group.date === today;
  const [dateLabel, weekdayLabel = ''] = group.label.split(' ');

  return (
    <View
      className={cn(
        'flex-row items-center justify-between gap-2 border-b border-border px-3.5 py-2.5',
        isToday ? 'bg-brand-subtle' : 'bg-surface-secondary',
      )}
    >
      <View className="min-w-0 flex-row items-baseline gap-1.5">
        <Text
          variant="body-strong"
          numberOfLines={1}
          className={isToday ? 'text-brand-text' : undefined}
        >
          {dateLabel}
        </Text>
        <Text variant="caption" tone="secondary">
          {weekdayLabel}
        </Text>
        {isToday ? (
          <View className="rounded border border-brand-text/40 bg-surface px-1 py-0.5">
            <Text variant="caption" tone="brand" className="text-[10px] font-semibold">
              今天
            </Text>
          </View>
        ) : null}
      </View>
      {group.summaryAvailable && group.count !== null && group.netTons !== null ? (
        <View className="flex-row items-baseline gap-1">
          <Text variant="caption" tone="secondary">
            {group.count} 单 ·
          </Text>
          <Text variant="body-strong" tone="brand" tabular>
            {group.netTons} 吨
          </Text>
        </View>
      ) : (
        <Text variant="caption" tone="secondary" tabular>
          已加载 {group.items.length} 条
        </Text>
      )}
    </View>
  );
}

function ListSkeleton() {
  return (
    <View className="gap-3">
      <View className="overflow-hidden rounded-2xl border border-border bg-surface">
        <View className="flex-row items-center justify-between border-b border-border bg-surface-secondary px-3.5 py-2.5">
          <View className="h-5 w-32 rounded bg-border/50" />
          <View className="h-4 w-24 rounded bg-border/50" />
        </View>
        {[0, 1].map((index) => (
          <View key={index} className={index > 0 ? 'border-t border-border/70' : undefined}>
            <View className="px-3.5 py-2.5">
              <View className="flex-row items-center justify-between">
                <View className="h-6 w-24 rounded bg-surface-secondary" />
                <View className="h-5 w-16 rounded bg-surface-secondary" />
              </View>
              <View className="mt-2 flex-row overflow-hidden rounded-[10px] border border-border/70">
                <View className="flex-1 gap-2 px-2.5 py-2">
                  <View className="h-3 w-16 rounded bg-surface-secondary" />
                  <View className="h-4 w-20 rounded bg-surface-secondary" />
                  <View className="h-3 w-28 rounded bg-surface-secondary" />
                </View>
                <View className="w-[120px] border-l border-border/70 bg-surface-secondary/45 px-2.5 py-2">
                  <View className="h-3 w-10 rounded bg-surface-secondary" />
                  <View className="mt-1 h-7 w-20 rounded bg-surface-secondary" />
                </View>
              </View>
              <View className="mt-1.5 flex-row justify-between">
                <View className="h-4 w-24 rounded bg-surface-secondary" />
                <View className="h-4 w-4 rounded bg-surface-secondary" />
              </View>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

export default function WeighbridgeRecordsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const { calendarToday } = useBeijingDayKey();

  const [periodMode, setPeriodMode] = useState<WeighbridgePeriodMode>('today');
  const [customFrom, setCustomFrom] = useState(() => beijingMonthStart());
  const [customTo, setCustomTo] = useState(() => calendarToday);
  const [datePickerTarget, setDatePickerTarget] = useState<'from' | 'to' | null>(null);

  const [keyword, setKeyword] = useState('');
  const [filters, setFilters] = useState<WeighbridgeFilterValues>({});
  const [draftFilters, setDraftFilters] = useState<WeighbridgeFilterValues>({});
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [selectedTicket, setSelectedTicket] = useState<{
    siteCode: string;
    ticketNo: string;
  } | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);

  const dateRange = useMemo(
    () => getPeriodDateRange(periodMode, customFrom, customTo),
    // calendarToday 跨日时触发重新计算区间
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [periodMode, customFrom, customTo, calendarToday],
  );

  const sitesQuery = useQuery({
    queryKey: ['app-wb-sites'],
    queryFn: fetchWeighbridgeSites,
    staleTime: MASTER_DATA_STALE_TIME,
    retry: false,
  });
  const materialsQuery = useQuery({
    queryKey: ['app-wb-materials'],
    queryFn: fetchWeighbridgeMaterials,
    staleTime: MASTER_DATA_STALE_TIME,
    retry: false,
  });
  const partiesQuery = useQuery({
    queryKey: ['app-wb-parties'],
    queryFn: fetchWeighbridgeParties,
    staleTime: MASTER_DATA_STALE_TIME,
    retry: false,
  });

  const siteOptions = useMemo(
    () =>
      (sitesQuery.data ?? [])
        .filter((site) => site.enabled !== false)
        .map((site) => ({
          value: site.code,
          label: site.name || site.code,
          subtitle: site.code,
          keywords: [site.code, site.name],
        })),
    [sitesQuery.data],
  );

  const materialOptions = useMemo(
    () =>
      (materialsQuery.data ?? [])
        .filter((material) => material.enabled !== false)
        .map((material) => ({
          value: material.code,
          label: material.name,
          subtitle: material.spec ? `${material.code} · ${material.spec}` : material.code,
          keywords: [material.code, material.name, material.spec ?? ''],
        })),
    [materialsQuery.data],
  );

  const partyOptions = useMemo(
    () =>
      (partiesQuery.data ?? [])
        .filter((party) => party.enabled !== false)
        .map((party) => ({
          value: party.code,
          label: party.name,
          subtitle: party.shortName ? `${party.code} · ${party.shortName}` : party.code,
          keywords: [party.code, party.name, party.shortName ?? ''],
        })),
    [partiesQuery.data],
  );

  const sharedFilterParams = useMemo(
    () => ({
      keyword,
      direction: filters.direction,
      status: filters.status,
      entryType: filters.entryType,
      siteCode: filters.siteCode,
      materialCode: filters.materialCode,
      partyCode: filters.partyCode,
      from: dateRange.from,
      to: dateRange.to,
    }),
    [keyword, filters, dateRange.from, dateRange.to],
  );

  const {
    data: ticketsData,
    isLoading: ticketsLoading,
    isError: ticketsError,
    error: ticketsErrorObj,
    refetch: refetchTickets,
    isRefetching: ticketsRefetching,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery<
    PaginatedTicketResult,
    Error,
    InfiniteData<PaginatedTicketResult, number>,
    readonly unknown[],
    number
  >({
    queryKey: ['app-wb-tickets', sharedFilterParams],
    queryFn: ({ pageParam }: { pageParam: number }) =>
      fetchWeighbridgeTickets({
        page: pageParam,
        pageSize: 20,
        includeDailySummary: pageParam === 1 ? true : undefined,
        ...sharedFilterParams,
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
  });

  const firstPage = ticketsData?.pages[0];

  const rawItems = useMemo(() => {
    const seen = new Set<string>();
    const deduped: TicketResult[] = [];
    for (const page of ticketsData?.pages ?? []) {
      for (const item of page.items) {
        const key = `${item.siteCode}::${item.ticket.ticketNo}`;
        if (seen.has(key)) continue;
        seen.add(key);
        deduped.push(item);
      }
    }
    return deduped;
  }, [ticketsData?.pages]);

  const allLoaded =
    !hasNextPage &&
    !ticketsError &&
    Boolean(firstPage) &&
    rawItems.length >= (firstPage?.total ?? 0);

  const groups = useMemo(
    () => groupTicketsByDay(rawItems, firstPage?.days, { allLoaded }),
    [rawItems, firstPage?.days, allLoaded],
  );

  const activeItem = useMemo(
    () =>
      selectedTicket
        ? (rawItems.find(
            (item) =>
              item.siteCode === selectedTicket.siteCode &&
              item.ticket.ticketNo === selectedTicket.ticketNo,
          ) ?? null)
        : null,
    [rawItems, selectedTicket],
  );

  const activeFilterCount = countActiveFilters(filters);

  const activeFilterLabels = useMemo(() => {
    const labels: string[] = [];
    if (keyword.trim()) labels.push(`关键词“${keyword.trim()}”`);
    if (filters.direction === 'inbound') labels.push('入厂');
    if (filters.direction === 'outbound') labels.push('出厂');
    if (filters.status === 'valid') labels.push('有效');
    if (filters.status === 'void') labels.push('已作废');
    if (filters.entryType === 'manual_supplement') labels.push('仅人工补单');
    if (filters.siteCode) {
      labels.push(
        siteOptions.find((option) => option.value === filters.siteCode)?.label ?? filters.siteCode,
      );
    }
    if (filters.materialCode) {
      labels.push(
        materialOptions.find((option) => option.value === filters.materialCode)?.label ??
          filters.materialCode,
      );
    }
    if (filters.partyCode) {
      labels.push(
        partyOptions.find((option) => option.value === filters.partyCode)?.label ??
          filters.partyCode,
      );
    }
    return labels;
  }, [keyword, filters, siteOptions, materialOptions, partyOptions]);

  const openFilters = () => {
    setDraftFilters(filters);
    setFiltersOpen(true);
  };

  const applyFilters = () => {
    setFilters(draftFilters);
    setFiltersOpen(false);
  };

  const resetAllFilters = () => {
    const empty: WeighbridgeFilterValues = {};
    setKeyword('');
    setFilters(empty);
    setDraftFilters(empty);
    setFiltersOpen(false);
  };

  const handleSelectDate = (selected: string) => {
    if (datePickerTarget === 'from') {
      setCustomFrom(selected);
      if (selected > customTo) setCustomTo(selected);
    } else if (datePickerTarget === 'to') {
      setCustomTo(selected);
      if (selected < customFrom) setCustomFrom(selected);
    }
  };

  const hasActiveConditions = Boolean(keyword.trim()) || activeFilterCount > 0;

  const handleLoadMore = () => {
    if (hasNextPage && !isFetchingNextPage) {
      void fetchNextPage();
    }
  };

  const renderListBody = () => {
    if (ticketsLoading) return <ListSkeleton />;
    if (ticketsError && rawItems.length === 0) {
      return (
        <ErrorState
          title="磅单查询失败"
          message={ticketsErrorObj instanceof Error ? ticketsErrorObj.message : '请确认网络后重试'}
          onRetry={() => void refetchTickets()}
        />
      );
    }
    if (rawItems.length === 0) {
      return (
        <EmptyState
          title={hasActiveConditions ? '没有匹配的过磅单' : '该时段暂无过磅记录'}
          description={
            hasActiveConditions
              ? '换个车牌号、调整筛选条件或切换时段试试。'
              : '车辆完成二次过磅并同步云端后会显示在这里。'
          }
          actionLabel={hasActiveConditions ? '清空筛选' : '重新加载'}
          onAction={() => {
            if (hasActiveConditions) resetAllFilters();
            else void refetchTickets();
          }}
        />
      );
    }

    return (
      <View className="gap-3 pb-6">
        {ticketsError ? (
          <View className="flex-row items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-subtle px-4 py-2.5">
            <Text variant="caption" tone="danger" className="flex-1">
              {ticketsErrorObj instanceof Error ? ticketsErrorObj.message : '刷新失败'}
            </Text>
            <Pressable
              onPress={() => void refetchTickets()}
              accessibilityRole="button"
              className="rounded-lg bg-surface px-2.5 py-1 active:bg-surface-secondary"
            >
              <Text variant="caption" tone="danger" className="font-semibold">
                重试
              </Text>
            </Pressable>
          </View>
        ) : null}

        {groups.map((group) => (
          <View
            key={group.date}
            className="overflow-hidden rounded-2xl border border-border bg-surface"
          >
            <DateGroupHeader group={group} today={calendarToday} />
            <View>
              {group.items.map((item, index) => (
                <React.Fragment key={`${item.siteCode}::${item.ticket.ticketNo}`}>
                  {index > 0 ? <View className="h-px bg-border/70" /> : null}
                  <WeighSlipRow
                    item={item}
                    onPress={(selected) => {
                      setSelectedTicket({
                        siteCode: selected.siteCode,
                        ticketNo: selected.ticket.ticketNo,
                      });
                      setDetailSheetOpen(true);
                    }}
                  />
                </React.Fragment>
              ))}
            </View>
          </View>
        ))}

        {isFetchingNextPage ? (
          <Button label="加载更多" variant="secondary" loading className="w-full" />
        ) : isFetchNextPageError ? (
          <Button
            label="加载失败，点击重试"
            variant="secondary"
            className="w-full"
            onPress={handleLoadMore}
          />
        ) : hasNextPage ? (
          <Button
            label="加载更多"
            variant="secondary"
            className="w-full"
            onPress={handleLoadMore}
          />
        ) : (
          <View className="flex-row items-center gap-3 py-3">
            <View className="h-px flex-1 bg-border" />
            <Text variant="caption" tone="tertiary">
              没有更多数据
            </Text>
            <View className="h-px flex-1 bg-border" />
          </View>
        )}
      </View>
    );
  };

  return (
    <ScreenScaffold
      scroll
      maxWidth="content"
      refreshing={ticketsRefetching}
      onRefresh={() => void refetchTickets()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader title="过磅单查询" onBack={() => safeBack(router)} />

      <SegmentedControl
        options={PERIOD_MODES}
        value={periodMode}
        onChange={(value) => setPeriodMode(value)}
        variant="brand"
        className="mb-3 bg-surface"
      />

      {periodMode === 'custom' ? (
        <View className="mb-3 flex-row items-center overflow-hidden rounded-xl border border-border bg-surface">
          <Pressable
            onPress={() => setDatePickerTarget('from')}
            accessibilityRole="button"
            accessibilityLabel="选择开始日期"
            className="min-h-[52px] flex-1 flex-row items-center justify-between px-4 py-2 active:bg-surface-secondary"
          >
            <View>
              <Text variant="caption" tone="secondary">
                开始日期
              </Text>
              <Text variant="body-sm" tabular className="mt-0.5 font-medium">
                {formatShortDate(customFrom)}
              </Text>
            </View>
            <Calendar size={16} strokeWidth={1.8} color={colors.foregroundTertiary} />
          </Pressable>
          <View className="h-8 w-px bg-border" />
          <Pressable
            onPress={() => setDatePickerTarget('to')}
            accessibilityRole="button"
            accessibilityLabel="选择结束日期"
            className="min-h-[52px] flex-1 flex-row items-center justify-between px-4 py-2 active:bg-surface-secondary"
          >
            <View>
              <Text variant="caption" tone="secondary">
                结束日期
              </Text>
              <Text variant="body-sm" tabular className="mt-0.5 font-medium">
                {formatShortDate(customTo)}
              </Text>
            </View>
            <Calendar size={16} strokeWidth={1.8} color={colors.foregroundTertiary} />
          </Pressable>
        </View>
      ) : null}

      <View className="mb-3 flex-row items-center gap-2">
        <View className="flex-1">
          <SearchBar
            value={keyword}
            onChangeText={setKeyword}
            placeholder="搜索车牌号、磅单号..."
          />
        </View>
        <Pressable
          onPress={openFilters}
          accessibilityRole="button"
          accessibilityLabel="打开过磅单筛选"
          className="min-h-[44px] flex-row items-center gap-1.5 rounded-xl border border-border bg-surface px-3 active:bg-surface-secondary"
        >
          <Filter
            size={16}
            strokeWidth={1.8}
            color={activeFilterCount > 0 ? colors.brandText : colors.foregroundSecondary}
          />
          <Text
            variant="body-sm"
            tone={activeFilterCount > 0 ? 'brand' : 'secondary'}
            className="font-medium"
          >
            筛选
          </Text>
          {activeFilterCount > 0 ? (
            <View className="min-w-[20px] items-center rounded-full bg-brand-subtle px-1.5 py-0.5">
              <Text variant="caption" tone="brand" className="font-semibold">
                {activeFilterCount}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      {activeFilterLabels.length > 0 ? (
        <View className="mb-3 flex-row items-center gap-2">
          <Text variant="caption" tone="secondary" numberOfLines={1} className="flex-1">
            已筛选：{activeFilterLabels.join(' · ')}
          </Text>
          <Pressable onPress={resetAllFilters} accessibilityRole="button">
            <Text variant="caption" tone="brand" className="font-semibold">
              清除
            </Text>
          </Pressable>
        </View>
      ) : null}

      {firstPage?.summary ? (
        <SummaryStrip summary={firstPage.summary} statusFilter={filters.status} />
      ) : null}

      {renderListBody()}

      <WeighbridgeTicketDetailSheet
        visible={detailSheetOpen && Boolean(activeItem)}
        item={activeItem}
        onClose={() => setDetailSheetOpen(false)}
      />

      <WeighbridgeFilterSheet
        visible={filtersOpen}
        values={draftFilters}
        onChange={setDraftFilters}
        onApply={applyFilters}
        onReset={() => setDraftFilters({})}
        onClose={() => setFiltersOpen(false)}
        siteOptions={siteOptions}
        materialOptions={materialOptions}
        partyOptions={partyOptions}
        sitesLoading={sitesQuery.isLoading}
        materialsLoading={materialsQuery.isLoading}
        partiesLoading={partiesQuery.isLoading}
      />

      <DatePickerModal
        visible={datePickerTarget !== null}
        title={datePickerTarget === 'from' ? '选择开始日期' : '选择结束日期'}
        value={datePickerTarget === 'from' ? customFrom : customTo}
        maxDate={calendarToday}
        onClose={() => setDatePickerTarget(null)}
        onSelect={handleSelectDate}
      />
    </ScreenScaffold>
  );
}
