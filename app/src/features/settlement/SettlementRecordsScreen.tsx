import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, SegmentedControl, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { filterPayments, type PaymentStateFilter } from './format';
import { PaymentDetailSheet } from './PaymentDetailSheet';
import { PaymentRecordsList } from './PaymentRecordsList';
import { SettlementFilterCard } from './SettlementFilterCard';
import type { SettlementFilters } from './SettlementFilterSheet';
import { useEmployeeSettlement } from './useEmployeeSettlement';

const PAYMENT_FILTER_OPTIONS: { value: PaymentStateFilter; label: string }[] = [
  { value: 'todo', label: '待确认' },
  { value: 'received', label: '已收款' },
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
      <PageHeader title="酒糟结算记录" onBack={() => safeBack(router)} />

      {isOffline ? <OfflineBanner message="当前离线，联网后才能刷新记录" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <LoadingState /> : null}

      {data ? (
        <>
          {!data.start ? (
            <View className="rounded-xl border border-warning-border bg-warning-subtle px-4 py-3">
              <Text variant="body-sm" tone="warning">
                财务尚未启用结算
              </Text>
            </View>
          ) : null}

          <SettlementFilterCard
            filters={filters}
            parties={data.parties}
            today={businessToday}
            onChange={applyFilters}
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
              variant="brand"
              size="lg"
              value={paymentFilter}
              onChange={(v) => {
                setPaymentFilter(v);
                setPaymentLimit(20);
              }}
              options={PAYMENT_FILTER_OPTIONS.map((opt) => ({
                ...opt,
                badge: paymentCounts[opt.value],
              }))}
            />
          )}

          {filteredPayments.length === 0 ? (
            <EmptyState title="暂无付款记录" />
          ) : (
            <PaymentRecordsList
              payments={filteredPayments.slice(0, paymentLimit)}
              onPressPayment={(payment) => {
                if (data.access.confirm) {
                  router.push(`/finance/grain-settlement-confirm/${payment.id}`);
                } else {
                  setSelectedPaymentId(payment.id);
                }
              }}
            />
          )}

          {filteredPayments.length > paymentLimit ? (
            <Button
              variant="secondary"
              label="加载更多"
              onPress={() => setPaymentLimit((prev) => prev + 20)}
            />
          ) : null}

          <PaymentDetailSheet
            visible={Boolean(selectedPayment) && !data.access.confirm}
            payment={selectedPayment}
            access={data.access}
            onClose={() => setSelectedPaymentId(null)}
          />
        </>
      ) : null}
    </ScreenScaffold>
  );
}
