import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ReceiptText } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';
import {
  FilterBar,
  GroupedList,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SearchBar,
  type FilterChipOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { OfflineBanner } from '@/components/feedback';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import {
  filterPayments,
  groupPaymentsByDay,
  money,
  monthDayLabel,
  paymentRecordView,
  paymentStatusLabel,
  settlementDateRangeLabel,
  statusTone,
  tons,
  type PaymentDayGroup,
  type PaymentStateFilter,
} from './format';
import { PaymentDetailSheet } from './PaymentDetailSheet';
import {
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { useEmployeeSettlement } from './useEmployeeSettlement';
import type { Payment } from './types';

interface FlatPaymentRow {
  key: string;
  payment: Payment;
  groupHeader?: PaymentDayGroup;
}

export default function SettlementRecordsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const params = useLocalSearchParams<{ pending?: string; payment?: string; party?: string }>();
  const { businessToday } = useBeijingDayKey();

  const [filters, setFilters] = useState<SettlementFilters>({
    party: params.party ?? '',
    from: '',
    to: '',
  });
  const [keyword, setKeyword] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [paymentFilter, setPaymentFilter] = useState<PaymentStateFilter>(
    params.pending === '1' ? 'todo' : 'all',
  );
  const [paymentLimit, setPaymentLimit] = useState(20);
  const [focusPaymentId, setFocusPaymentId] = useState<number>(Number(params.payment) || 0);
  const [selectedPaymentId, setSelectedPaymentId] = useState<number | null>(
    Number(params.payment) || null,
  );

  const paramKey = `${params.pending ?? ''}|${params.payment ?? ''}|${params.party ?? ''}`;
  const [syncedParamKey, setSyncedParamKey] = useState(paramKey);
  if (syncedParamKey !== paramKey) {
    setSyncedParamKey(paramKey);
    const paramPayment = Number(params.payment) || 0;
    if (params.party !== undefined) {
      setFilters((prev) => ({ ...prev, party: params.party ?? '' }));
    }
    if (paramPayment > 0) {
      setFocusPaymentId(paramPayment);
      setSelectedPaymentId(paramPayment);
      if (params.pending === '1') setPaymentFilter('todo');
    } else if (params.pending === '1') {
      setPaymentFilter('todo');
      setFocusPaymentId(0);
    }
  }

  const { q, data, isOffline, paymentCounts } = useEmployeeSettlement(filters);

  const redirectedPaymentIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (
      data?.access.confirm &&
      selectedPaymentId !== null &&
      redirectedPaymentIdRef.current !== selectedPaymentId
    ) {
      redirectedPaymentIdRef.current = selectedPaymentId;
      router.replace(`/finance/grain-settlement-confirm/${selectedPaymentId}`);
    }
  }, [data?.access.confirm, selectedPaymentId, router]);

  const tabOptions = useMemo<readonly FilterChipOption<PaymentStateFilter>[]>(
    () => [
      { value: 'todo', label: paymentCounts.todo > 0 ? `待确认(${paymentCounts.todo})` : '待确认' },
      { value: 'received', label: '已收款' },
      { value: 'closed', label: '退回/撤回' },
      { value: 'all', label: '全部' },
    ],
    [paymentCounts.todo],
  );

  const filteredPayments = useMemo(() => {
    const base = filterPayments(data?.payments ?? [], paymentFilter, focusPaymentId);
    const trimmed = keyword.trim().toLowerCase();
    if (!trimmed) return base;
    return base.filter(
      (p) =>
        p.name.toLowerCase().includes(trimmed) ||
        p.party.toLowerCase().includes(trimmed) ||
        (p.remark ?? '').toLowerCase().includes(trimmed) ||
        p.lines.some((line) => line.plate.toLowerCase().includes(trimmed)),
    );
  }, [data?.payments, paymentFilter, focusPaymentId, keyword]);

  const flatRows = useMemo<FlatPaymentRow[]>(() => {
    const sliced = filteredPayments.slice(0, paymentLimit);
    const groups = groupPaymentsByDay(sliced);
    const list: FlatPaymentRow[] = [];
    for (const group of groups) {
      group.payments.forEach((payment, idx) => {
        list.push({
          key: String(payment.id),
          payment,
          groupHeader: idx === 0 ? group : undefined,
        });
      });
    }
    return list;
  }, [filteredPayments, paymentLimit]);

  const selectedPayment = useMemo(
    () =>
      selectedPaymentId !== null
        ? (data?.payments.find((p) => p.id === selectedPaymentId) ?? null)
        : null,
    [data?.payments, selectedPaymentId],
  );

  const applyFilters = (next: SettlementFilters) => {
    setFilters(next);
    setPaymentLimit(20);
  };

  const activeFilterCount = (filters.party ? 1 : 0) + (filters.from || filters.to ? 1 : 0);
  const partyLabel = filters.party
    ? (data?.parties.find((p) => p.code === filters.party)?.name ?? filters.party)
    : '';
  const filterSummary = [
    partyLabel ? `客户：${partyLabel}` : '',
    filters.from || filters.to
      ? settlementDateRangeLabel(filters.from, filters.to, businessToday)
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const renderRow = ({ item: row }: { item: FlatPaymentRow }) => {
    const { payment, groupHeader } = row;
    const { totalAmount, totalKg, proofCount, createdDate, priceLabel, remarkText } =
      paymentRecordView(payment);
    const subtitleParts = [
      tons(totalKg),
      priceLabel,
      `${payment.lines.length} 车`,
      `${proofCount} 张凭证`,
    ].filter(Boolean);
    const metaText = payment.reason
      ? `退回：${payment.reason}`
      : remarkText
        ? `备注：${remarkText}`
        : createdDate
          ? `提交于 ${monthDayLabel(createdDate)}`
          : undefined;

    return (
      <View>
        {groupHeader ? (
          <View className="flex-row items-center justify-between gap-3 bg-surface-secondary/70 px-4 py-2.5">
            <Text variant="body-sm" tabular className="font-semibold">
              {groupHeader.label}
            </Text>
            <Text variant="caption" tone="secondary" tabular>
              {groupHeader.payments.length} 单 · {money(groupHeader.totalAmount)}
            </Text>
          </View>
        ) : null}
        <RecordRow
          icon={ReceiptText}
          iconColor={colors.moduleSettlement}
          title={payment.name}
          badge={{ label: paymentStatusLabel(payment), tone: statusTone(payment.state) }}
          alertBadge={payment.changed ? { label: '磅单已变化', tone: 'danger' } : undefined}
          primaryValue={money(totalAmount)}
          subtitle={subtitleParts.join(' · ')}
          meta={metaText}
          onPress={() => {
            if (data?.access.confirm) {
              router.push(`/finance/grain-settlement-confirm/${payment.id}`);
            } else {
              setSelectedPaymentId(payment.id);
            }
          }}
        />
      </View>
    );
  };

  return (
    <ScreenScaffold
      branded
      scroll={false}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="酒糟结算记录"
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className="gap-2 pb-0.5">
          <SearchBar
            appearance="navy"
            value={keyword}
            onChangeText={(text) => {
              setKeyword(text);
              setPaymentLimit(20);
            }}
            placeholder="搜客户、车牌、备注"
          />
          <FilterBar
            tone="navy"
            options={tabOptions}
            value={paymentFilter}
            onChange={(v) => {
              setFocusPaymentId(0);
              setPaymentFilter(v);
              setPaymentLimit(20);
            }}
            onOpenFilterSheet={() => setFilterSheetOpen(true)}
            activeFilterCount={activeFilterCount}
          />
        </View>
      }
      banner={isOffline ? <OfflineBanner message="当前离线，联网后才能刷新记录" /> : null}
    >
      <GroupedList
        data={flatRows}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        loading={q.isPending}
        error={q.error ? q.error.message : null}
        onRetry={() => void q.refetch()}
        refreshing={q.isFetching && !q.isPending}
        onRefresh={() => void q.refetch()}
        hasNextPage={filteredPayments.length > paymentLimit}
        onEndReached={() => setPaymentLimit((prev) => prev + 20)}
        total={filteredPayments.length}
        unit="单"
        listHeader={
          (data && !data.start) || focusPaymentId > 0 || filterSummary ? (
            <View className="gap-2 pb-1">
              {data && !data.start ? (
                <View className="rounded-2xl bg-warning-subtle px-4 py-3">
                  <Text variant="body-sm" tone="warning">
                    财务尚未启用结算
                  </Text>
                </View>
              ) : null}
              {focusPaymentId > 0 ? (
                <View className="flex-row items-center justify-between gap-2 rounded-2xl bg-brand-subtle px-4 py-2.5">
                  <Text variant="caption" tone="brand" className="font-medium">
                    当前仅展示指定付款记录
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setFocusPaymentId(0);
                      setPaymentFilter('all');
                    }}
                  >
                    <Text variant="caption" tone="brand" className="font-semibold">
                      显示全部
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              {filterSummary ? (
                <View className="flex-row items-center gap-2 px-1">
                  <Text variant="caption" tone="secondary" numberOfLines={1} className="flex-1">
                    已筛选：{filterSummary}
                  </Text>
                  <Pressable
                    onPress={() => applyFilters({ party: '', from: '', to: '' })}
                    accessibilityRole="button"
                  >
                    <Text variant="caption" tone="brand" className="font-semibold">
                      清除
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : undefined
        }
        emptyTitle="暂无付款记录"
        emptyActionLabel={keyword || activeFilterCount > 0 || focusPaymentId > 0 ? '重置筛选' : undefined}
        onEmptyAction={
          keyword || activeFilterCount > 0 || focusPaymentId > 0
            ? () => {
                setKeyword('');
                setFocusPaymentId(0);
                setPaymentFilter('all');
                applyFilters({ party: '', from: '', to: '' });
              }
            : undefined
        }
      />

      <SettlementFilterSheet
        visible={filterSheetOpen}
        values={filters}
        parties={data?.parties ?? []}
        showPartyFilter
        today={businessToday}
        onApply={applyFilters}
        onClose={() => setFilterSheetOpen(false)}
      />

      {data ? (
        <PaymentDetailSheet
          visible={Boolean(selectedPayment) && !data.access.confirm}
          payment={selectedPayment}
          access={data.access}
          onClose={() => setSelectedPaymentId(null)}
        />
      ) : null}
    </ScreenScaffold>
  );
}
