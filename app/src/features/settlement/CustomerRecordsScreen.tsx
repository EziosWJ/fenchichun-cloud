import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold } from '@/components/shared';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { queryClient } from '@/lib/query';
import { generateIdempotencyKey, isConflictError, normalizeApiError } from '@/services/api';
import { useAuthStore } from '@/stores/auth';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { executeWithKey } from './api';
import { filterPayments, type PaymentStateFilter } from './format';
import { PaymentDetailSheet } from './PaymentDetailSheet';
import { PaymentRow } from './Receipt';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { useLedger } from './useLedger';

const PAYMENT_FILTERS: { value: PaymentStateFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'todo', label: '处理中' },
  { value: 'paid', label: '已结清' },
  { value: 'closed', label: '已退回/撤回' },
];

type Command = { body: Record<string, unknown>; key: string };

export default function CustomerRecordsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ payment?: string; state?: string; visit?: string }>();
  const version = useAuthStore((s) => s.sessionVersion);
  const { isOffline } = useNetworkStatus();
  const { businessToday } = useBeijingDayKey();

  const [paymentFilter, setPaymentFilter] = useState<PaymentStateFilter>(() =>
    params.state && PAYMENT_FILTERS.some((f) => f.value === params.state)
      ? (params.state as PaymentStateFilter)
      : 'all',
  );
  const [focusPaymentId, setFocusPaymentId] = useState<number>(() => Number(params.payment) || 0);
  const [selectedPaymentId, setSelectedPaymentId] = useState<number | null>(
    () => Number(params.payment) || null,
  );
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [limit, setLimit] = useState(20);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState<Command>();
  const pending = useRef(false);

  const paramKey = `${params.payment ?? ''}|${params.state ?? ''}|${params.visit ?? ''}`;
  const [syncedParamKey, setSyncedParamKey] = useState(paramKey);
  if (syncedParamKey !== paramKey) {
    setSyncedParamKey(paramKey);
    const paramPayment = Number(params.payment) || 0;
    setLimit(20);
    if (paramPayment > 0) {
      setPaymentFilter('all');
      setFocusPaymentId(paramPayment);
      setSelectedPaymentId(paramPayment);
    } else {
      if (params.state && PAYMENT_FILTERS.some((f) => f.value === params.state)) {
        setPaymentFilter(params.state as PaymentStateFilter);
      }
      setFocusPaymentId(0);
      setSelectedPaymentId(null);
    }
  }

  const q = useLedger(from, to);
  const data = q.data;
  const disabled = isOffline || busy || q.isFetching || Boolean(q.error);

  async function sendWithdraw(cmd: Command) {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    const current = () => useAuthStore.getState().sessionVersion === version;
    try {
      await executeWithKey(cmd.body, cmd.key);
      if (!current()) return;
      setUncertain(undefined);
      setSelectedPaymentId(null);
      setFocusPaymentId(0);
      toast.success('已撤回，可重新选单');
      router.navigate({
        pathname: '/(customer)/settle',
        params: { visit: String(Date.now()) },
      });
    } catch (e) {
      if (!current()) return;
      const err = normalizeApiError(e);
      if (isConflictError(err)) {
        setUncertain(undefined);
        setSelectedPaymentId(null);
        toast.warning('状态已变化，请核对最新记录');
      } else if (['network', 'timeout', 'server'].includes(err.kind)) {
        setUncertain(cmd);
        toast.warning('撤回结果未确认，请先刷新核对');
      } else {
        setUncertain(undefined);
        toast.error(err.message);
      }
    } finally {
      if (current()) {
        await Promise.all(
          ['grain-settlement', 'messages'].map((key) =>
            queryClient.invalidateQueries({ queryKey: [key] }),
          ),
        );
        setBusy(false);
      }
      pending.current = false;
    }
  }

  const paymentTodoCount = useMemo(
    () =>
      (data?.payments ?? []).filter((p) => p.state === 'submitted' || p.state === 'review').length,
    [data?.payments],
  );

  const payments = useMemo(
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

  const applyDateFilters = (next: SettlementFilters) => {
    setFrom(next.from);
    setTo(next.to);
    setFocusPaymentId(0);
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

      {isOffline ? <OfflineBanner message="离线，暂不能撤回凭证" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? <LoadingState /> : null}

      {uncertain ? (
        <View className="gap-2 rounded-xl border border-warning-border bg-warning-subtle p-3.5">
          <Text variant="body-sm" tone="warning">
            上次撤回结果未确认，请刷新核对
          </Text>
          <View className="flex-row gap-2">
            <Button
              label="按原请求重试"
              size="sm"
              className="flex-1"
              disabled={disabled}
              onPress={() => void sendWithdraw(uncertain)}
            />
            <Button
              label="已完成核对"
              variant="ghost"
              size="sm"
              className="flex-1"
              disabled={busy}
              onPress={() => setUncertain(undefined)}
            />
          </View>
        </View>
      ) : null}

      <SettlementFilterBar
        filters={{ party: '', from, to }}
        today={businessToday}
        onChange={applyDateFilters}
        onOpenSheet={() => setFilterSheetOpen(true)}
      />

      {data && !data.start ? (
        <View className="rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
          <Text variant="body-sm" tone="warning">
            尚未启用结算
          </Text>
        </View>
      ) : null}

      {data?.start ? (
        <View className="gap-3">
          {focusPaymentId > 0 ? (
            <Button
              variant="ghost"
              label="显示全部结算记录"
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
              options={PAYMENT_FILTERS.map((opt) => ({
                ...opt,
                badge: opt.value === 'todo' && paymentTodoCount > 0 ? paymentTodoCount : undefined,
              }))}
              onChange={(v) => {
                setPaymentFilter(v);
                setLimit(20);
              }}
            />
          )}

          <View className="rounded-2xl border border-border bg-surface px-4">
            {payments.length === 0 ? (
              <EmptyState title="暂无结算记录" />
            ) : (
              payments.slice(0, limit).map((p, index) => (
                <React.Fragment key={p.id}>
                  {index > 0 ? <Separator /> : null}
                  <PaymentRow payment={p} onPress={() => setSelectedPaymentId(p.id)} />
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

      {data ? (
        <PaymentDetailSheet
          visible={Boolean(selectedPayment)}
          payment={selectedPayment}
          access={data.access}
          disabled={disabled || Boolean(uncertain)}
          submitting={busy}
          onClose={() => setSelectedPaymentId(null)}
          onExecute={(body) =>
            void sendWithdraw({
              body,
              key: generateIdempotencyKey(),
            })
          }
        />
      ) : null}
    </ScreenScaffold>
  );
}
