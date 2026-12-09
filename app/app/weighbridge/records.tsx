import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery, type InfiniteData } from '@tanstack/react-query';
import { Calendar, Filter } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DatePickerModal,
  PageHeader,
  ScreenScaffold,
  SearchBar,
  StatusBadge,
} from '@/components/shared';
import { EmptyState, ErrorState, OfflineBanner } from '@/components/feedback';
import { fmtDateTime } from '@/features/finance/format';
import {
  calcFinalNet,
  fetchWeighbridgeMaterials,
  fetchWeighbridgeParties,
  fetchWeighbridgeSites,
  fetchWeighbridgeTickets,
  fetchWeighbridgeTotals,
  formatLocalDate,
  formatMilliTonne,
  formatShortDate,
  getPeriodDateRange,
  type WeighbridgePeriodMode,
} from '@/features/weighbridge/api';
import {
  groupTicketsByDay,
  type WeighSlipDayGroup,
} from '@/features/weighbridge/display';
import { WeighSlipRow } from '@/features/weighbridge/WeighSlipRow';
import { WeighSlipSummary } from '@/features/weighbridge/WeighSlipSummary';
import {
  WeighbridgeFilterSheet,
  type WeighbridgeFilterValues,
} from '@/features/weighbridge/WeighbridgeFilterSheet';
import type { TicketResult } from '@/features/weighbridge/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import type { PaginatedResult } from '@/services/api';

const PERIOD_MODES: { value: WeighbridgePeriodMode; label: string }[] = [
  { value: 'today', label: '今天' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'custom', label: '自定义' },
];

const FILTER_LABELS: Record<WeighbridgeFilterValues['filter'], string> = {
  all: '全部',
  inbound: '入厂',
  outbound: '出厂',
  void: '已作废',
};

function summaryLabel(mode: WeighbridgePeriodMode): string {
  switch (mode) {
    case 'today':
      return '今天总重量';
    case 'week':
      return '本周总重量';
    case 'month':
      return '本月总重量';
    default:
      return '所选时段总重量';
  }
}

function RecordDetailCard({ item }: { item: TicketResult }) {
  const { ticket } = item;
  const isVoid = item.status === 'void';
  const isReopened = !isVoid && Boolean(ticket.previousTicketNo);
  const netTons = calcFinalNet(ticket);

  return (
    <View className="rounded-xl border border-border bg-surface p-4">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1">
          <Text variant="title-sm" tabular>
            {ticket.plate}
          </Text>
          <Text variant="caption" tone="secondary" tabular className="mt-0.5">
            磅单号：{ticket.ticketNo}
          </Text>
        </View>
        <StatusBadge
          label={isVoid ? '已作废' : isReopened ? '重开有效' : '有效磅单'}
          tone={isVoid ? 'danger' : isReopened ? 'info' : 'success'}
        />
      </View>

      {isVoid && item.voidReason ? (
        <View className="mt-3 rounded-xl border border-danger-border bg-danger-subtle px-3 py-2">
          <Text variant="caption" tone="danger">
            作废原因：{item.voidReason}
            {item.voidedBy ? ` · 操作人 ${item.voidedBy}` : ''}
          </Text>
        </View>
      ) : null}

      <Separator className="my-3.5" />

      <View className="gap-2.5">
        <DetailRow
          label="物料 / 方向"
          value={`${ticket.materialName || ticket.materialCode}${ticket.materialSpec ? `（${ticket.materialSpec}）` : ''} · ${ticket.direction === 'outbound' ? '出厂' : '入厂'}`}
        />
        <DetailRow label="往来主体" value={ticket.partyName || '—'} />
        <DetailRow label="过磅厂区" value={item.siteCode} />
        <DetailRow label="开单时间" value={fmtDateTime(ticket.issuedAt || ticket.secondConfirmedAt)} tabular />
        <DetailRow
          label="首磅 / 回磅"
          value={`${fmtDateTime(ticket.firstConfirmedAt)} / ${fmtDateTime(ticket.secondConfirmedAt)}`}
          tabular
        />
        {ticket.previousTicketNo ? (
          <DetailRow label="重开原单号" value={ticket.previousTicketNo} tabular />
        ) : null}
        {ticket.driver || ticket.driverPhone ? (
          <DetailRow label="司机 / 电话" value={`${ticket.driver || '-'} ${ticket.driverPhone || ''}`.trim()} />
        ) : null}
        {ticket.issuerName ? <DetailRow label="司磅员" value={ticket.issuerName} /> : null}
        {ticket.adjustmentRemark ? <DetailRow label="调整备注" value={ticket.adjustmentRemark} /> : null}
      </View>

      <Separator className="my-3.5" />

      <View className="flex-row justify-between rounded-lg bg-surface-secondary px-3 py-2.5">
        <View>
          <Text variant="caption" tone="secondary">毛重</Text>
          <Text variant="body-strong" tabular className="mt-0.5">{ticket.finalGross} 吨</Text>
        </View>
        <View>
          <Text variant="caption" tone="secondary">皮重</Text>
          <Text variant="body-strong" tabular className="mt-0.5">{ticket.finalTare} 吨</Text>
        </View>
        <View>
          <Text variant="caption" tone="secondary">扣重</Text>
          <Text variant="body-strong" tabular className="mt-0.5">{ticket.netAdjustment || '0.00'} 吨</Text>
        </View>
        <View className="items-end">
          <Text variant="caption" tone="secondary">扣后净重</Text>
          <Text variant="body-strong" tone="brand" tabular className="mt-0.5 font-bold">
            {netTons} 吨
          </Text>
        </View>
      </View>
    </View>
  );
}

function DetailRow({ label, value, tabular = false }: { label: string; value: string; tabular?: boolean }) {
  return (
    <View className="flex-row items-start justify-between gap-4">
      <Text variant="body-sm" tone="secondary">{label}</Text>
      <Text variant="body-sm" tabular={tabular} className="flex-1 text-right font-medium">{value}</Text>
    </View>
  );
}

function DateGroupHeader({ group }: { group: WeighSlipDayGroup }) {
  const colors = useThemeColors();
  return (
    <View className="flex-row flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
      <View className="flex-row items-center gap-1.5">
        <Calendar size={16} strokeWidth={1.8} color={colors.foregroundSecondary} />
        <Text variant="body-strong" numberOfLines={1}>
          {group.label}
        </Text>
      </View>
      <View className="flex-row items-baseline gap-1">
        <Text variant="caption" tone="secondary">共 {group.count} 条 小计：</Text>
        <Text variant="body-strong" tone="brand" tabular>
          {group.netTons} 吨
        </Text>
      </View>
    </View>
  );
}

function ListSkeleton() {
  return (
    <View className="gap-5">
      <View className="overflow-hidden rounded-xl bg-surface">
        <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
          <View className="h-5 w-32 rounded bg-surface-secondary" />
          <View className="h-4 w-24 rounded bg-surface-secondary" />
        </View>
        {[0, 1, 2].map((index) => (
          <View key={index}>
            {index > 0 ? <View className="h-px bg-border" /> : null}
            <View className="flex-row items-stretch py-3 pl-4 pr-4">
              <View className="w-[76px] flex-none gap-2">
                <View className="h-6 w-14 rounded bg-surface-secondary" />
                <View className="h-5 w-12 rounded-full bg-surface-secondary" />
              </View>
              <View className="w-px self-stretch bg-border" />
              <View className="min-w-0 flex-1 gap-2 pl-2">
                <View className="h-5 w-24 rounded bg-surface-secondary" />
                <View className="h-4 w-36 rounded bg-surface-secondary" />
                <View className="h-4 w-24 rounded bg-surface-secondary" />
              </View>
              <View className="w-px self-stretch bg-border" />
              <View className="w-[104px] flex-none items-end gap-2 pl-2">
                <View className="h-3 w-10 rounded bg-surface-secondary" />
                <View className="h-7 w-20 rounded bg-surface-secondary" />
                <View className="h-3 w-24 rounded bg-surface-secondary" />
              </View>
              <View className="w-4 flex-none" />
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

  const [periodMode, setPeriodMode] = useState<WeighbridgePeriodMode>('today');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return formatLocalDate(d);
  });
  const [customTo, setCustomTo] = useState(() => formatLocalDate());
  const [datePickerTarget, setDatePickerTarget] = useState<'from' | 'to' | null>(null);

  const [keyword, setKeyword] = useState('');
  const [filters, setFilters] = useState<WeighbridgeFilterValues>({ filter: 'all' });
  const [draftFilters, setDraftFilters] = useState<WeighbridgeFilterValues>({ filter: 'all' });
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [selectedTicketNo, setSelectedTicketNo] = useState<string | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);

  const dateRange = useMemo(
    () => getPeriodDateRange(periodMode, customFrom, customTo),
    [periodMode, customFrom, customTo],
  );

  const sitesQuery = useQuery({
    queryKey: ['app-wb-sites'],
    queryFn: fetchWeighbridgeSites,
    retry: false,
  });
  const materialsQuery = useQuery({
    queryKey: ['app-wb-materials'],
    queryFn: fetchWeighbridgeMaterials,
    retry: false,
  });
  const partiesQuery = useQuery({
    queryKey: ['app-wb-parties'],
    queryFn: fetchWeighbridgeParties,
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
      direction:
        filters.filter === 'inbound' || filters.filter === 'outbound'
          ? filters.filter
          : undefined,
      status: filters.filter === 'void' ? ('void' as const) : undefined,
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
    PaginatedResult<TicketResult>,
    Error,
    InfiniteData<PaginatedResult<TicketResult>, number>,
    readonly unknown[],
    number
  >({
    queryKey: ['app-wb-tickets', sharedFilterParams],
    queryFn: ({ pageParam }: { pageParam: number }) =>
      fetchWeighbridgeTickets({
        page: pageParam,
        pageSize: 20,
        ...sharedFilterParams,
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
  });

  const totalsQuery = useQuery({
    queryKey: ['app-wb-totals', sharedFilterParams],
    queryFn: () => fetchWeighbridgeTotals(sharedFilterParams),
    retry: false,
  });

  const totalsSummary = useMemo(() => {
    let validCount = 0;
    let totalMilli = 0;
    let inboundMilli = 0;
    let outboundMilli = 0;
    for (const row of totalsQuery.data ?? []) {
      validCount += row.count;
      totalMilli += row.netMilliTonne;
      if (row.direction === 'inbound') inboundMilli += row.netMilliTonne;
      else if (row.direction === 'outbound') outboundMilli += row.netMilliTonne;
    }
    return {
      validCount,
      totalTons: formatMilliTonne(totalMilli),
      inboundTons: formatMilliTonne(inboundMilli),
      outboundTons: formatMilliTonne(outboundMilli),
    };
  }, [totalsQuery.data]);

  const rawItems = useMemo(
    () => ticketsData?.pages.flatMap((page) => page.items) ?? [],
    [ticketsData?.pages],
  );
  const groups = useMemo(() => groupTicketsByDay(rawItems), [rawItems]);
  const activeItem = useMemo(
    () => rawItems.find((item) => item.ticket.ticketNo === selectedTicketNo) ?? null,
    [rawItems, selectedTicketNo],
  );

  const activeFilterCount =
    (filters.filter !== 'all' ? 1 : 0) +
    (filters.siteCode ? 1 : 0) +
    (filters.materialCode ? 1 : 0) +
    (filters.partyCode ? 1 : 0);

  const activeFilterLabels = useMemo(() => {
    const labels: string[] = [];
    if (keyword.trim()) labels.push(`关键词“${keyword.trim()}”`);
    if (filters.filter !== 'all') labels.push(FILTER_LABELS[filters.filter]);
    if (filters.siteCode) {
      labels.push(siteOptions.find((option) => option.value === filters.siteCode)?.label ?? filters.siteCode);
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
    const empty: WeighbridgeFilterValues = { filter: 'all' };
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
    if (ticketsError) {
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
      <View className="gap-5 pb-6">
        {groups.map((group) => (
          <View key={group.date} className="overflow-hidden rounded-xl bg-surface">
            <DateGroupHeader group={group} />
            <View>
              {group.items.map((item, index) => (
                <React.Fragment key={`${item.siteCode}-${item.ticket.ticketNo}`}>
                  {index > 0 ? <View className="h-px bg-border" /> : null}
                  <WeighSlipRow
                    item={item}
                    onPress={(selected) => {
                      setSelectedTicketNo(selected.ticket.ticketNo);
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
      onRefresh={() => {
        void refetchTickets();
        void totalsQuery.refetch();
      }}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader title="过磅单查询" onBack={() => router.back()} />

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
              <Text variant="caption" tone="secondary">开始日期</Text>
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
              <Text variant="caption" tone="secondary">结束日期</Text>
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

      <WeighSlipSummary
        label={summaryLabel(periodMode)}
        totalTons={totalsSummary.totalTons}
        validCount={totalsSummary.validCount}
        inboundTons={totalsSummary.inboundTons}
        outboundTons={totalsSummary.outboundTons}
        loading={totalsQuery.isLoading}
      />

      {renderListBody()}

      <BottomSheetModal
        visible={detailSheetOpen && Boolean(activeItem)}
        title="过磅单明细"
        onClose={() => setDetailSheetOpen(false)}
      >
        {activeItem ? <RecordDetailCard item={activeItem} /> : null}
      </BottomSheetModal>

      <WeighbridgeFilterSheet
        visible={filtersOpen}
        values={draftFilters}
        onChange={setDraftFilters}
        onApply={applyFilters}
        onReset={() => setDraftFilters({ filter: 'all' })}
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
        maxDate={formatLocalDate()}
        onClose={() => setDatePickerTarget(null)}
        onSelect={handleSelectDate}
      />
    </ScreenScaffold>
  );
}
