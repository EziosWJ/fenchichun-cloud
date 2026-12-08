import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Calendar, ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react-native';
import { useBreakpoint, useThemeColors } from '@/design-system';
import { Button, cn, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DatePickerModal,
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
  SearchBar,
  SectionHeader,
  type SelectOption,
  StatusBadge,
} from '@/components/shared';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { WeighingRecordItem } from '@/components/business';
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
  mapTicketToRecord,
  type WeighbridgePeriodMode,
} from '@/features/weighbridge/api';
import type { TicketResult } from '@/features/weighbridge/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type FilterType = 'all' | 'inbound' | 'outbound' | 'void';

const PERIOD_MODES: { value: WeighbridgePeriodMode; label: string }[] = [
  { value: 'today', label: '今日' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'custom', label: '自定义' },
];

const FILTERS: { key: FilterType; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'inbound', label: '入厂' },
  { key: 'outbound', label: '出厂' },
  { key: 'void', label: '已作废' },
];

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
          value={`${ticket.materialName || ticket.materialCode}${ticket.materialSpec ? `(${ticket.materialSpec})` : ''} · ${ticket.direction === 'outbound' ? '出厂' : '入厂'}`}
        />
        <DetailRow label="往来主体" value={ticket.partyName || '散户 / 临时主体'} />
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

export default function WeighbridgeRecordsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isExpanded } = useBreakpoint();
  const { isOffline } = useNetworkStatus();

  const [periodMode, setPeriodMode] = useState<WeighbridgePeriodMode>('today');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return formatLocalDate(d);
  });
  const [customTo, setCustomTo] = useState(() => formatLocalDate());
  const [datePickerTarget, setDatePickerTarget] = useState<'from' | 'to' | null>(null);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [siteCode, setSiteCode] = useState<string | undefined>(undefined);
  const [materialCode, setMaterialCode] = useState<string | undefined>(undefined);
  const [partyCode, setPartyCode] = useState<string | undefined>(undefined);

  const [keyword, setKeyword] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [page, setPage] = useState(1);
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

  const sharedFilterParams = useMemo(
    () => ({
      keyword,
      direction: filter === 'inbound' || filter === 'outbound' ? filter : undefined,
      status: filter === 'void' ? ('void' as const) : undefined,
      siteCode,
      materialCode,
      partyCode,
      from: dateRange.from,
      to: dateRange.to,
    }),
    [keyword, filter, siteCode, materialCode, partyCode, dateRange.from, dateRange.to],
  );

  const query = useQuery({
    queryKey: ['app-wb-tickets', page, sharedFilterParams],
    queryFn: () =>
      fetchWeighbridgeTickets({
        page,
        pageSize: 20,
        ...sharedFilterParams,
      }),
  });

  const totalsQuery = useQuery({
    queryKey: ['app-wb-totals', sharedFilterParams],
    queryFn: () => fetchWeighbridgeTotals(sharedFilterParams),
    retry: false,
  });

  const siteOptions = useMemo<SelectOption<string>[]>(
    () =>
      (sitesQuery.data ?? [])
        .filter((s) => s.enabled !== false)
        .map((s) => ({
          value: s.code,
          label: s.name || s.code,
          subtitle: s.code,
          keywords: [s.code, s.name],
        })),
    [sitesQuery.data],
  );

  const materialOptions = useMemo<SelectOption<string>[]>(
    () =>
      (materialsQuery.data ?? [])
        .filter((m) => m.enabled !== false)
        .map((m) => ({
          value: m.code,
          label: m.name,
          subtitle: m.spec ? `${m.code} · ${m.spec}` : m.code,
          keywords: [m.code, m.name, m.spec ?? ''],
        })),
    [materialsQuery.data],
  );

  const partyOptions = useMemo<SelectOption<string>[]>(
    () =>
      (partiesQuery.data ?? [])
        .filter((p) => p.enabled !== false)
        .map((p) => ({
          value: p.code,
          label: p.name,
          subtitle: p.shortName ? `${p.code} · ${p.shortName}` : p.code,
          keywords: [p.code, p.name, p.shortName ?? ''],
        })),
    [partiesQuery.data],
  );

  const totalsSummary = useMemo(() => {
    let validCount = 0;
    let inboundMilli = 0;
    let outboundMilli = 0;
    for (const row of totalsQuery.data ?? []) {
      validCount += row.count;
      if (row.direction === 'inbound') inboundMilli += row.netMilliTonne;
      else if (row.direction === 'outbound') outboundMilli += row.netMilliTonne;
    }
    return {
      validCount,
      inboundTons: formatMilliTonne(inboundMilli),
      outboundTons: formatMilliTonne(outboundMilli),
    };
  }, [totalsQuery.data]);

  const rawItems = useMemo(() => query.data?.items ?? [], [query.data?.items]);
  const total = query.data?.total ?? 0;

  const activeItem = useMemo(
    () =>
      rawItems.find((item) => item.ticket.ticketNo === selectedTicketNo) ??
      (isExpanded ? rawItems[0] ?? null : null),
    [rawItems, selectedTicketNo, isExpanded],
  );

  const advancedFilterCount = (siteCode ? 1 : 0) + (materialCode ? 1 : 0) + (partyCode ? 1 : 0);

  const handleSelectDate = (selected: string) => {
    if (datePickerTarget === 'from') {
      setCustomFrom(selected);
      if (selected > customTo) setCustomTo(selected);
      setPage(1);
    } else if (datePickerTarget === 'to') {
      setCustomTo(selected);
      if (selected < customFrom) setCustomFrom(selected);
      setPage(1);
    }
  };

  const resetAllFilters = () => {
    setKeyword('');
    setFilter('all');
    setSiteCode(undefined);
    setMaterialCode(undefined);
    setPartyCode(undefined);
    setPage(1);
  };

  const renderListBody = () => {
    if (query.isLoading) {
      return <LoadingState message="正在查询云端过磅单..." />;
    }
    if (query.isError) {
      return (
        <ErrorState
          title="磅单查询失败"
          message={query.error instanceof Error ? query.error.message : '请确认网络后重试'}
          onRetry={() => void query.refetch()}
        />
      );
    }
    if (rawItems.length === 0) {
      return (
        <EmptyState
          title={keyword || filter !== 'all' || advancedFilterCount > 0 ? '没有匹配的过磅单' : '该时段暂无过磅记录'}
          description={
            keyword || filter !== 'all' || advancedFilterCount > 0
              ? '换个车牌号、调整筛选条件或切换时段试试。'
              : '车辆完成二次过磅并同步云端后会显示在这里。'
          }
          actionLabel={keyword || filter !== 'all' || advancedFilterCount > 0 ? '清空筛选' : '重新加载'}
          onAction={() => {
            if (keyword || filter !== 'all' || advancedFilterCount > 0) {
              resetAllFilters();
            } else {
              void query.refetch();
            }
          }}
        />
      );
    }

    return (
      <View className="gap-4 pb-6">
        <View className="overflow-hidden rounded-2xl border border-border bg-surface">
          {rawItems.map((item, index) => {
            const record = mapTicketToRecord(item);
            const isSelected = activeItem?.ticket.ticketNo === record.ticketNo;
            return (
              <React.Fragment key={`${item.siteCode}-${item.ticket.ticketNo || 'row'}-${index}`}>
                {index > 0 ? <Separator /> : null}
                <WeighingRecordItem
                  record={record}
                  selected={isSelected}
                  onPress={(rec) => {
                    setSelectedTicketNo(rec.ticketNo);
                    if (!isExpanded) {
                      setDetailSheetOpen(true);
                    }
                  }}
                />
              </React.Fragment>
            );
          })}
        </View>

        {total > 20 ? (
          <View className="flex-row items-center justify-between">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            <Text variant="caption" tone="secondary" tabular>
              第 {page} 页 · 共 {Math.max(1, Math.ceil(total / 20))} 页（{total} 单）
            </Text>
            <Button
              size="sm"
              variant="outline"
              disabled={page * 20 >= total}
              onPress={() => setPage((p) => p + 1)}
            >
              下一页
            </Button>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <ScreenScaffold
      scroll
      maxWidth="workspace"
      refreshing={query.isRefetching}
      onRefresh={() => {
        void query.refetch();
        void totalsQuery.refetch();
      }}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="过磅单查询"
        subtitle="支持按时段、厂区、物料、往来主体与方向精准检索"
        onBack={() => router.back()}
      />

      {/* 时段切换 */}
      <View className="mb-3 flex-row rounded-xl border border-border bg-surface p-1">
        {PERIOD_MODES.map((item) => {
          const active = periodMode === item.value;
          return (
            <Pressable
              key={item.value}
              onPress={() => {
                setPeriodMode(item.value);
                setPage(1);
              }}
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

      {/* 自定义日期选择 */}
      {periodMode === 'custom' ? (
        <View className="mb-3 flex-row items-center overflow-hidden rounded-2xl border border-border bg-surface">
          <Pressable
            onPress={() => setDatePickerTarget('from')}
            accessibilityRole="button"
            className="min-h-[54px] flex-1 flex-row items-center justify-between px-4 py-2 active:bg-surface-secondary"
          >
            <View>
              <Text variant="caption" tone="secondary">开始日期</Text>
              <Text variant="body-sm" tabular className="mt-0.5 font-medium">
                {formatShortDate(customFrom)}
              </Text>
            </View>
            <Calendar size={16} color={colors.foregroundTertiary} />
          </Pressable>
          <View className="h-8 w-px bg-border" />
          <Pressable
            onPress={() => setDatePickerTarget('to')}
            accessibilityRole="button"
            className="min-h-[54px] flex-1 flex-row items-center justify-between px-4 py-2 active:bg-surface-secondary"
          >
            <View>
              <Text variant="caption" tone="secondary">结束日期</Text>
              <Text variant="body-sm" tabular className="mt-0.5 font-medium">
                {formatShortDate(customTo)}
              </Text>
            </View>
            <Calendar size={16} color={colors.foregroundTertiary} />
          </Pressable>
        </View>
      ) : null}

      {/* 搜索栏 + 高级筛选开关 */}
      <View className="mb-3 flex-row items-center gap-2">
        <View className="flex-1">
          <SearchBar
            value={keyword}
            onChangeText={(text) => {
              setKeyword(text);
              setPage(1);
            }}
            placeholder="搜车牌号、磅单号..."
          />
        </View>
        <Pressable
          onPress={() => setFiltersOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel="高级筛选"
          className={cn(
            'min-h-[44px] flex-row items-center gap-1.5 rounded-xl border px-3',
            filtersOpen || advancedFilterCount > 0
              ? 'border-brand-text/40 bg-brand-subtle'
              : 'border-border bg-surface',
          )}
        >
          <SlidersHorizontal
            size={16}
            color={filtersOpen || advancedFilterCount > 0 ? colors.brandText : colors.foregroundSecondary}
          />
          <Text
            variant="caption"
            tone={filtersOpen || advancedFilterCount > 0 ? 'brand' : 'secondary'}
            className="font-medium"
          >
            筛选{advancedFilterCount > 0 ? `(${advancedFilterCount})` : ''}
          </Text>
          {filtersOpen ? (
            <ChevronUp size={14} color={colors.brandText} />
          ) : (
            <ChevronDown size={14} color={colors.foregroundTertiary} />
          )}
        </Pressable>
      </View>

      {/* 可展开多维筛选（厂区 / 物料 / 往来主体） */}
      {filtersOpen ? (
        <View className="mb-3 gap-2.5 rounded-2xl border border-border bg-surface p-3.5">
          <SearchableSelect
            title="选择过磅厂区"
            placeholder="全部厂区"
            searchPlaceholder="搜索厂区名称或编码..."
            options={siteOptions}
            value={siteCode}
            loading={sitesQuery.isLoading}
            clearable
            onChange={(val) => {
              setSiteCode(val);
              setPage(1);
            }}
          />
          <SearchableSelect
            title="选择过磅物料"
            placeholder="全部物料"
            searchPlaceholder="搜索物料名称或编码..."
            options={materialOptions}
            value={materialCode}
            loading={materialsQuery.isLoading}
            clearable
            onChange={(val) => {
              setMaterialCode(val);
              setPage(1);
            }}
          />
          <SearchableSelect
            title="选择往来主体"
            placeholder="全部往来主体"
            searchPlaceholder="搜索供货商或客户..."
            options={partyOptions}
            value={partyCode}
            loading={partiesQuery.isLoading}
            clearable
            onChange={(val) => {
              setPartyCode(val);
              setPage(1);
            }}
          />
          {advancedFilterCount > 0 ? (
            <Pressable onPress={resetAllFilters} className="self-end py-1">
              <Text variant="caption" tone="brand" className="font-medium">
                清空所有筛选
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* 方向与状态过滤芯片 */}
      <View className="mb-4 flex-row flex-wrap gap-2">
        {FILTERS.map((item) => {
          const selected = filter === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => {
                setFilter(item.key);
                setPage(1);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              className={cn(
                'min-h-[34px] items-center justify-center rounded-full border px-3.5 py-1',
                selected ? 'border-brand-text/40 bg-brand-subtle' : 'border-border bg-surface',
              )}
            >
              <Text
                variant="caption"
                maxFontSizeMultiplier={1.3}
                tone={selected ? 'brand' : 'secondary'}
                className={selected ? 'font-semibold' : 'font-normal'}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* 统计汇总卡 */}
      <View className="mb-4 rounded-2xl border border-border bg-surface p-4">
        <View className="flex-row items-center justify-between">
          <Text variant="caption" tone="secondary">
            有效过磅汇总
          </Text>
          <Text variant="caption" tone="secondary">
            {dateRange.label}
          </Text>
        </View>
        <View className="mt-3 flex-row items-center justify-between">
          <View className="flex-1">
            <Text variant="caption" tone="secondary">有效车次</Text>
            <Text variant="title-sm" tabular className="mt-0.5 font-bold">
              {totalsSummary.validCount} 车
            </Text>
          </View>
          <View className="flex-1 items-center border-x border-border">
            <Text variant="caption" tone="secondary">入厂净重</Text>
            <Text variant="title-sm" tabular tone="brand" className="mt-0.5 font-bold">
              {totalsSummary.inboundTons} 吨
            </Text>
          </View>
          <View className="flex-1 items-end">
            <Text variant="caption" tone="secondary">出厂净重</Text>
            <Text variant="title-sm" tabular className="mt-0.5 font-bold">
              {totalsSummary.outboundTons} 吨
            </Text>
          </View>
        </View>
      </View>

      {isExpanded ? (
        <View className="flex-row gap-5">
          <View className="flex-1">{renderListBody()}</View>
          <View className="w-[380px]">
            <SectionHeader title="磅单明细" />
            {activeItem ? (
              <RecordDetailCard item={activeItem} />
            ) : (
              <View className="rounded-xl border border-border bg-surface p-6">
                <Text variant="body-sm" tone="secondary" className="text-center">
                  在左侧选择一条磅单查看毛重、皮重与扣重明细
                </Text>
              </View>
            )}
          </View>
        </View>
      ) : (
        renderListBody()
      )}

      <BottomSheetModal
        visible={!isExpanded && detailSheetOpen && Boolean(activeItem)}
        title="过磅单明细"
        onClose={() => setDetailSheetOpen(false)}
      >
        {activeItem ? <RecordDetailCard item={activeItem} /> : null}
      </BottomSheetModal>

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
