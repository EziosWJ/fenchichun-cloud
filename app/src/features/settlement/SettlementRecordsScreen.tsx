import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold } from '@/components/shared';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { filterPayments, type PaymentStateFilter } from './format';
import { PaymentDetailSheet } from './PaymentDetailSheet';
import { PaymentRow } from './Receipt';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { useEmployeeSettlement } from './useEmployeeSettlement';

const PAYMENT_FILTER_OPTIONS: { value: PaymentStateFilter; label: string }[] = [
  { value: 'todo', label: '待处理' },
  { value: 'submitted', label: '待审核' },
  { value: 'review', label: '审核中' },
  { value: 'paid', label: '已结清' },
  { value: 'closed', label: '已退回/撤回' },
  { value: 'all', label: '全部' },
];

export default function SettlementRecordsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ pending?: string; payment?: string; party?: string }>();
  const { businessToday } = useBeijingDayKey();

  const [filters, setFilters] = useState<SettlementFilters>({
    party: params.party ?? '',
    from: '',
    to: '',
  });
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

  const { q, data, mutation, runCommand, disabled, isOffline, paymentCounts } =
    useEmployeeSettlement(filters, (action) => {
      if (action === 'confirm' || action === 'return') {
        setSelectedPaymentId(null);
      }
    });

  const filteredPayments = useMemo(
    () => filterPayments(data?.payments ?? [], paymentFilter, focusPaymentId),
    [data?.payments, paymentFilter, focusPaymentId],
  );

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

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
    >
      <PageHeader title="酒糟结算记录" onBack={() => router.back()} />

      {isOffline ? <OfflineBanner message="当前离线，联网后才能审核或下账" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <LoadingState /> : null}

      {data ? (
        <>
          {!data.start ? (
            <View className="rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
              <Text variant="body-sm" tone="warning">
                财务尚未启用结算
              </Text>
            </View>
          ) : null}

          <SettlementFilterBar
            filters={filters}
            parties={data.parties}
            showPartyFilter
            today={businessToday}
            onChange={applyFilters}
            onOpenSheet={() => setFilterSheetOpen(true)}
          />

          {focusPaymentId > 0 ? (
            <Button
              variant="ghost"
              label="显示全部付款记录"
              onPress={() => {
                setFocusPaymentId(0);
                setPaymentFilter('all');
              }}
            />
          ) : (
            <SegmentedControl
              scrollable
              size="sm"
              value={paymentFilter}
              onChange={(v) => {
                setPaymentFilter(v);
                setPaymentLimit(20);
              }}
              options={PAYMENT_FILTER_OPTIONS.map((opt) => {
                const count = paymentCounts[opt.value];
                return {
                  ...opt,
                  badge:
                    ['todo', 'submitted', 'review'].includes(opt.value) && count > 0
                      ? count
                      : undefined,
                };
              })}
            />
          )}

          <View className="rounded-2xl border border-border bg-surface px-4">
            {filteredPayments.length === 0 ? (
              <EmptyState title="暂无付款记录" />
            ) : (
              filteredPayments.slice(0, paymentLimit).map((p, index) => (
                <React.Fragment key={p.id}>
                  {index > 0 ? <Separator /> : null}
                  <PaymentRow
                    payment={p}
                    showPartyName
                    onPress={() => setSelectedPaymentId(p.id)}
                  />
                </React.Fragment>
              ))
            )}
          </View>

          {filteredPayments.length > paymentLimit ? (
            <Button
              variant="secondary"
              label="加载更多"
              onPress={() => setPaymentLimit((prev) => prev + 20)}
            />
          ) : null}

          <SettlementFilterSheet
            visible={filterSheetOpen}
            values={filters}
            parties={data.parties}
            showPartyFilter
            today={businessToday}
            onApply={applyFilters}
            onClose={() => setFilterSheetOpen(false)}
          />

          <PaymentDetailSheet
            visible={Boolean(selectedPayment)}
            payment={selectedPayment}
            access={data.access}
            disabled={disabled}
            submitting={mutation.isPending}
            onClose={() => setSelectedPaymentId(null)}
            onExecute={(body) => void runCommand(body)}
          />
        </>
      ) : null}
    </ScreenScaffold>
  );
}
