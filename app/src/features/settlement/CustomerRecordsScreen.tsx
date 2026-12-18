import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold } from '@/components/shared';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { filterPayments, type PaymentStateFilter } from './format';
import { PaymentRow } from './Receipt';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { useLedger } from './useLedger';

const PAYMENT_FILTERS: { value: PaymentStateFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'todo', label: '待确认' },
  { value: 'received', label: '已收款' },
  { value: 'closed', label: '已退回/撤回' },
];

export default function CustomerRecordsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ payment?: string; state?: string; visit?: string }>();
  const { isOffline } = useNetworkStatus();
  const { businessToday } = useBeijingDayKey();

  const [paymentFilter, setPaymentFilter] = useState<PaymentStateFilter>(() =>
    params.state && PAYMENT_FILTERS.some((f) => f.value === params.state)
      ? (params.state as PaymentStateFilter)
      : 'all',
  );
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [limit, setLimit] = useState(20);

  const paramState = params.state ?? '';
  const paramVisit = params.visit ?? '';
  const paramKey = `${paramState}|${paramVisit}`;
  const [syncedParamKey, setSyncedParamKey] = useState(paramKey);
  if (syncedParamKey !== paramKey) {
    setSyncedParamKey(paramKey);
    setLimit(20);
    if (paramState && PAYMENT_FILTERS.some((f) => f.value === paramState)) {
      setPaymentFilter(paramState as PaymentStateFilter);
    }
  }

  const paramPayment = Number(params.payment) || 0;
  useEffect(() => {
    if (paramPayment > 0) {
      router.setParams({ payment: '' });
      router.push({ pathname: '/customer-payment-detail', params: { id: String(paramPayment) } });
    }
  }, [paramPayment, router]);

  const q = useLedger(from, to);
  const data = q.data;

  const paymentTodoCount = useMemo(
    () => (data?.payments ?? []).filter((p) => p.state === 'submitted').length,
    [data?.payments],
  );

  const payments = useMemo(
    () => filterPayments(data?.payments ?? [], paymentFilter),
    [data?.payments, paymentFilter],
  );

  const applyDateFilters = (next: SettlementFilters) => {
    setFrom(next.from);
    setTo(next.to);
    setLimit(20);
  };

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
    >
      <PageHeader title="结算记录" />

      {isOffline ? <OfflineBanner message="离线，暂不能刷新最新记录" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? <LoadingState /> : null}

      <SettlementFilterBar
        filters={{ party: '', from, to }}
        today={businessToday}
        onChange={applyDateFilters}
        onOpenSheet={() => setFilterSheetOpen(true)}
      />

      {data && !data.start ? (
        <View className="border-y border-warning-border bg-warning-subtle px-4 py-3">
          <Text variant="body-sm" tone="warning">
            尚未启用结算
          </Text>
        </View>
      ) : null}

      {data?.start ? (
        <View className="gap-3">
          <SegmentedControl
            scrollable
            size="sm"
            value={paymentFilter}
            options={PAYMENT_FILTERS.map((opt) => ({
              ...opt,
              badge: opt.value === 'todo' && paymentTodoCount > 0 ? paymentTodoCount : undefined,
            }))}
            onChange={(v) => {
              setPaymentFilter(v);
              setLimit(20);
            }}
          />

          <View className="border-y border-border bg-surface px-4">
            {payments.length === 0 ? (
              <EmptyState title="暂无结算记录" />
            ) : (
              payments.slice(0, limit).map((p, index) => (
                <React.Fragment key={p.id}>
                  {index > 0 ? <Separator /> : null}
                  <PaymentRow
                    payment={p}
                    onPress={() =>
                      router.push({
                        pathname: '/customer-payment-detail',
                        params: { id: String(p.id) },
                      })
                    }
                  />
                </React.Fragment>
              ))
            )}
          </View>

          {payments.length > limit ? (
            <Button
              label="加载更多"
              variant="secondary"
              onPress={() => setLimit((prev) => prev + 20)}
            />
          ) : null}
        </View>
      ) : null}

      <SettlementFilterSheet
        visible={filterSheetOpen}
        values={{ party: '', from, to }}
        showPartyFilter={false}
        today={businessToday}
        onApply={applyDateFilters}
        onClose={() => setFilterSheetOpen(false)}
      />
    </ScreenScaffold>
  );
}
