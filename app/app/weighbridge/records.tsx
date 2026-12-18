import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery, type InfiniteData } from '@tanstack/react-query';
import { Text, cn } from '@/components/ui';
import {
  FilterBar,
  GroupedList,
  MetricSummaryStrip,
  PageHeader,
  PeriodBar,
  ScreenScaffold,
  SearchBar,
  StatusBadge,
  type FilterChipOption,
  type MetricSummaryItem,
  type PeriodBarValue,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { OfflineBanner } from '@/components/feedback';
import {
  fetchWeighbridgeMaterials,
  fetchWeighbridgeParties,
  fetchWeighbridgeSites,
  fetchWeighbridgeTickets,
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

type DirectionTab = '' | 'inbound' | 'outbound';

const DIRECTION_TABS: readonly FilterChipOption<DirectionTab>[] = [
  { value: '', label: '全部' },
  { value: 'inbound', label: '入厂' },
  { value: 'outbound', label: '出厂' },
];

interface FlatWeighRow {
  key: string;
  item: TicketResult;
  groupHeader?: WeighSlipDayGroup;
}

function buildSummaryMetrics(
  summary: TicketSummary,
  statusFilter?: 'valid' | 'void',
): MetricSummaryItem[] {
  if (statusFilter === 'void') {
    return [{ key: 'void', label: '已作废磅单', value: `${summary.voidCount} 单`, tone: 'danger' }];
  }

  const items: MetricSummaryItem[] = [
    {
      key: 'inbound',
      label: `入厂有效 (${summary.inbound.count} 车)`,
      value: `${formatMilliTonne2(summary.inbound.netMilliTonne)} 吨`,
    },
    {
      key: 'outbound',
      label: `出厂有效 (${summary.outbound.count} 车)`,
      value: `${formatMilliTonne2(summary.outbound.netMilliTonne)} 吨`,
    },
  ];
  if (summary.voidCount > 0) {
    items.push({
      key: 'void',
      label: '作废',
      value: `${summary.voidCount} 单`,
      tone: 'danger',
    });
  }
  return items;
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
        'flex-row items-center justify-between gap-2 px-4 py-2.5',
        isToday ? 'bg-brand-subtle/70' : 'bg-surface-secondary/70',
      )}
    >
      <View className="min-w-0 flex-row items-center gap-1.5">
        <Text
          variant="body-sm"
          tabular
          numberOfLines={1}
          className={cn('font-semibold', isToday && 'text-brand-text')}
        >
          {dateLabel}
        </Text>
        <Text variant="caption" tone="secondary">
          {weekdayLabel}
        </Text>
        {isToday ? <StatusBadge label="今天" tone="brand" /> : null}
      </View>
      {group.summaryAvailable && group.count !== null && group.netTons !== null ? (
        <View className="flex-row items-baseline gap-1">
          <Text variant="caption" tone="secondary" tabular>
            {group.count} 单 ·
          </Text>
          <Text variant="body-sm" tone="brand" tabular className="font-semibold">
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

export default function WeighbridgeRecordsScreen() {
  const router = useRouter();
  const { isOffline } = useNetworkStatus();
  const { calendarToday } = useBeijingDayKey();

  const [periodMode, setPeriodMode] = useState<WeighbridgePeriodMode>('today');
  const [customFrom, setCustomFrom] = useState(() => beijingMonthStart());
  const [customTo, setCustomTo] = useState(() => calendarToday);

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

  const flatRows = useMemo<FlatWeighRow[]>(() => {
    const list: FlatWeighRow[] = [];
    for (const group of groups) {
      group.items.forEach((item, index) => {
        list.push({
          key: `${item.siteCode}::${item.ticket.ticketNo}`,
          item,
          groupHeader: index === 0 ? group : undefined,
        });
      });
    }
    return list;
  }, [groups]);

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
  const drawerFilterCount =
    (filters.status ? 1 : 0) +
    (filters.entryType ? 1 : 0) +
    (filters.siteCode ? 1 : 0) +
    (filters.materialCode ? 1 : 0) +
    (filters.partyCode ? 1 : 0);

  const activeFilterLabels = useMemo(() => {
    const labels: string[] = [];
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
  }, [filters, siteOptions, materialOptions, partyOptions]);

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

  const handlePeriodChange = (next: PeriodBarValue) => {
    setPeriodMode(next.preset);
    if (next.preset === 'custom') {
      setCustomFrom(next.startDate);
      setCustomTo(next.endDate);
    }
  };

  const hasActiveConditions = Boolean(keyword.trim()) || activeFilterCount > 0;

  const summaryItems = useMemo(
    () => (firstPage?.summary ? buildSummaryMetrics(firstPage.summary, filters.status) : []),
    [firstPage, filters.status],
  );

  const listHeader = useMemo(() => {
    const hasPartialError = ticketsError && rawItems.length > 0;
    if (!hasPartialError && activeFilterLabels.length === 0 && summaryItems.length === 0) {
      return undefined;
    }

    return (
      <View className="gap-2.5 pb-1">
        {hasPartialError ? (
          <View className="flex-row items-center justify-between gap-3 rounded-2xl bg-danger-subtle px-4 py-2.5">
            <Text variant="caption" tone="danger" className="flex-1">
              {ticketsErrorObj instanceof Error ? ticketsErrorObj.message : '刷新失败'}
            </Text>
            <Pressable
              onPress={() => void refetchTickets()}
              accessibilityRole="button"
              className="rounded-full bg-surface px-3 py-1 active:bg-surface-secondary"
            >
              <Text variant="caption" tone="danger" className="font-semibold">
                重试
              </Text>
            </Pressable>
          </View>
        ) : null}

        {activeFilterLabels.length > 0 ? (
          <View className="flex-row items-center gap-2 px-1">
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

        {summaryItems.length > 0 ? (
          <MetricSummaryStrip tone="surface" items={summaryItems} />
        ) : null}
      </View>
    );
  }, [
    ticketsError,
    rawItems.length,
    ticketsErrorObj,
    refetchTickets,
    activeFilterLabels,
    summaryItems,
  ]);

  return (
    <ScreenScaffold
      branded
      scroll={false}
      maxWidth="content"
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="过磅单查询"
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className="gap-2 pb-0.5">
          <SearchBar
            appearance="navy"
            value={keyword}
            onChangeText={setKeyword}
            placeholder="搜车牌号、磅单号"
          />
          <PeriodBar
            tone="navy"
            preset={periodMode}
            startDate={customFrom}
            endDate={customTo}
            maxDate={calendarToday}
            onChange={handlePeriodChange}
          />
          <FilterBar
            tone="navy"
            options={DIRECTION_TABS}
            value={filters.direction ?? ''}
            onChange={(direction) =>
              setFilters((prev) => ({ ...prev, direction: direction || undefined }))
            }
            onOpenFilterSheet={openFilters}
            activeFilterCount={drawerFilterCount}
          />
        </View>
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <GroupedList
        data={flatRows}
        keyExtractor={(row) => row.key}
        renderItem={({ item: row }) => (
          <View>
            {row.groupHeader ? (
              <DateGroupHeader group={row.groupHeader} today={calendarToday} />
            ) : null}
            <WeighSlipRow
              item={row.item}
              onPress={(selected) => {
                setSelectedTicket({
                  siteCode: selected.siteCode,
                  ticketNo: selected.ticket.ticketNo,
                });
                setDetailSheetOpen(true);
              }}
            />
          </View>
        )}
        loading={ticketsLoading}
        skeletonShowIcon={false}
        error={
          ticketsError && rawItems.length === 0
            ? ticketsErrorObj instanceof Error
              ? ticketsErrorObj.message
              : '请确认网络后重试'
            : null
        }
        errorTitle="磅单查询失败"
        onRetry={() => void refetchTickets()}
        refreshing={ticketsRefetching && !isFetchingNextPage}
        onRefresh={() => void refetchTickets()}
        hasNextPage={hasNextPage}
        fetchingNextPage={isFetchingNextPage}
        onEndReached={() => void fetchNextPage()}
        total={firstPage?.total}
        unit="单"
        listHeader={listHeader}
        emptyTitle={hasActiveConditions ? '没有匹配的过磅单' : '该时段暂无过磅记录'}
        emptyActionLabel={hasActiveConditions ? '清空筛选' : '重新加载'}
        onEmptyAction={() => {
          if (hasActiveConditions) resetAllFilters();
          else void refetchTickets();
        }}
      />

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
    </ScreenScaffold>
  );
}
