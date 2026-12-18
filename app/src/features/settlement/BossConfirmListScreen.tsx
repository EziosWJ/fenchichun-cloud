import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { filterPayments, type PaymentStateFilter } from './format';
import { PaymentRow } from './Receipt';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { useEmployeeSettlement } from './useEmployeeSettlement';

const CONFIRM_FILTER_OPTIONS: { value: PaymentStateFilter; label: string }[] = [
  { value: 'submitted', label: '待确认' },
  { value: 'received', label: '已收款' },
  { value: 'returned', label: '已退回' },
  { value: 'all', label: '全部' },
];

export default function BossConfirmListScreen() {
  const router = useRouter();
  const { businessToday } = useBeijingDayKey();

  const [filters, setFilters] = useState<SettlementFilters>({
    party: '',
    from: '',
    to: '',
  });
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [paymentFilter, setPaymentFilter] = useState<PaymentStateFilter>('submitted');
  const [limit, setLimit] = useState(20);

  const { q, data, isOffline, paymentCounts } = useEmployeeSettlement(filters);

  const filteredPayments = useMemo(
    () => filterPayments(data?.payments ?? [], paymentFilter),
    [data?.payments, paymentFilter],
  );

  const applyFilters = (next: SettlementFilters) => {
    setFilters(next);
    setLimit(20);
  };

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
    >
      <PageHeader title="收款确认" onBack={() => safeBack(router)} />

      {isOffline ? <OfflineBanner message="当前离线，联网后才能确认收款" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <LoadingState /> : null}

      {data ? (
        !data.access.confirm ? (
          <EmptyState title="仅具备收款确认权限的人员可访问" />
        ) : (
          <>
            {!data.start ? (
              <View className="border-y border-warning-border bg-warning-subtle px-4 py-3">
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

            <SegmentedControl
              scrollable
              size="sm"
              value={paymentFilter}
              onChange={(v) => {
                setPaymentFilter(v);
                setLimit(20);
              }}
              options={CONFIRM_FILTER_OPTIONS.map((opt) => ({
                ...opt,
                badge:
                  opt.value === 'submitted' && paymentCounts.submitted > 0
                    ? paymentCounts.submitted
                    : undefined,
              }))}
            />

            <View className="border-y border-border bg-surface px-4">
              {filteredPayments.length === 0 ? (
                <EmptyState
                  title={paymentFilter === 'submitted' ? '暂无待确认收款记录' : '暂无符合条件的记录'}
                />
              ) : (
                filteredPayments.slice(0, limit).map((p, index) => (
                  <React.Fragment key={p.id}>
                    {index > 0 ? <Separator /> : null}
                    <PaymentRow
                      payment={p}
                      showPartyName
                      onPress={() => router.push(`/finance/grain-settlement-confirm/${p.id}`)}
                    />
                  </React.Fragment>
                ))
              )}
            </View>

            {filteredPayments.length > limit ? (
              <Button
                variant="secondary"
                label="加载更多"
                onPress={() => setLimit((prev) => prev + 20)}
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
          </>
        )
      ) : null}
    </ScreenScaffold>
  );
}
