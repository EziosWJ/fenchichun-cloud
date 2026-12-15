import React, { useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { queryClient } from '@/lib/query';
import { generateIdempotencyKey, normalizeApiError } from '@/services/api';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, SectionHeader, StatusBadge } from '@/components/shared';
import { EmptyState, ErrorState, LoadingState, OfflineBanner, toast } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAuthStore } from '@/stores/auth';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { executeWithKey, ledger } from './api';
import {
  filterPayments,
  groups,
  money,
  status,
  statusTone,
  tons,
  type PaymentStateFilter,
} from './format';
import { PaymentDetailSheet } from './PaymentDetailSheet';
import { PricingView } from './PricingView';
import { PaymentRow } from './Receipt';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { CustomerSummaryRow, SummaryCard } from './SummaryCard';

const TICKET_FILTERS = ['all', 'open', 'unpriced', 'pending', 'paid'] as const;
const PAYMENT_FILTER_OPTIONS: { value: PaymentStateFilter; label: string }[] = [
  { value: 'todo', label: '待处理' },
  { value: 'submitted', label: '待审核' },
  { value: 'review', label: '审核中' },
  { value: 'paid', label: '已结清' },
  { value: 'closed', label: '已退回/撤回' },
  { value: 'all', label: '全部' },
];

export default function SettlementScreen() {
  const router = useRouter();
  const c = useThemeColors();
  const params = useLocalSearchParams<{ pending?: string; payment?: string; price?: string }>();
  const user = useAuthStore((s) => s.user);
  const version = useAuthStore((s) => s.sessionVersion);
  const { isOffline } = useNetworkStatus();
  const { businessToday } = useBeijingDayKey();

  const isOwnerRole = Boolean(user?.roles.some((r) => r.roleCode === 'DG_OWNER'));
  const [tab, setTab] = useState<'total' | 'tickets' | 'payments' | 'price'>(() =>
    params.pending === '1' || params.payment
      ? 'payments'
      : params.price === '1' && isOwnerRole
        ? 'price'
        : 'total',
  );
  const [filters, setFilters] = useState<SettlementFilters>({ party: '', from: '', to: '' });
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [ticketFilter, setTicketFilter] = useState<string>('all');
  const [ticketLimit, setTicketLimit] = useState(30);
  const [paymentFilter, setPaymentFilter] = useState<PaymentStateFilter>(
    params.pending === '1' ? 'todo' : 'all',
  );
  const [paymentLimit, setPaymentLimit] = useState(20);
  const [focusPaymentId, setFocusPaymentId] = useState<number>(Number(params.payment) || 0);
  const [selectedPaymentId, setSelectedPaymentId] = useState<number | null>(
    Number(params.payment) || null,
  );

  const paramKey = `${params.pending ?? ''}|${params.payment ?? ''}|${params.price ?? ''}`;
  const [syncedParamKey, setSyncedParamKey] = useState(paramKey);
  if (syncedParamKey !== paramKey) {
    setSyncedParamKey(paramKey);
    const paramPayment = Number(params.payment) || 0;
    if (paramPayment > 0) {
      setTab('payments');
      setFocusPaymentId(paramPayment);
      setSelectedPaymentId(paramPayment);
      if (params.pending === '1') setPaymentFilter('todo');
    } else if (params.pending === '1') {
      setTab('payments');
      setPaymentFilter('todo');
      setFocusPaymentId(0);
    } else if (params.price === '1' && isOwnerRole) {
      setTab('price');
    }
  }

  const q = useQuery({
    queryKey: ['grain-settlement', version, user?.id, filters],
    queryFn: () => ledger(filters as unknown as Record<string, string>),
    retry: false,
    gcTime: 0,
  });

  const data = q.data;
  const activeTab = tab === 'price' && data && !data.access.owner ? 'total' : tab;

  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const current = () => useAuthStore.getState().sessionVersion === version;

  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => {
      const payload = JSON.stringify(body);
      if (attempt.current?.payload !== payload) {
        attempt.current = { payload, key: generateIdempotencyKey() };
      }
      return executeWithKey(body, attempt.current.key);
    },
    retry: false,
  });

  const runCommand = async (body: Record<string, unknown>): Promise<boolean> => {
    if (isOffline || mutation.isPending || q.isFetching || q.error) return false;
    try {
      await mutation.mutateAsync(body);
      attempt.current = null;
      if (!current()) return false;
      await Promise.all([
        q.refetch(),
        queryClient.invalidateQueries({ queryKey: ['messages'] }),
      ]);
      if (!current()) return false;

      switch (body.action) {
        case 'review':
          toast.success('已进入审核');
          break;
        case 'reverse':
          toast.success('已撤销下账，恢复审核中');
          break;
        case 'confirm':
          setSelectedPaymentId(null);
          toast.success('已确认到账并下账');
          break;
        case 'return':
          setSelectedPaymentId(null);
          toast.success('已退回付款凭证');
          break;
        case 'price':
          toast.success('单价已更新');
          break;
        default:
          toast.success('操作成功');
      }
      return true;
    } catch (e) {
      if (!current()) return false;
      const error = normalizeApiError(e);
      const uncertain = ['timeout', 'server', 'network'].includes(error.kind);
      if (!uncertain) attempt.current = null;
      void q.refetch();
      if (uncertain) {
        toast.warning('结果未确认，请先核对付款记录或单价', error.message);
      } else {
        toast.error('操作失败', error.message);
      }
      return false;
    }
  };

  const disabled = isOffline || mutation.isPending || q.isFetching || Boolean(q.error);

  const ticketCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: 0,
      open: 0,
      unpriced: 0,
      pending: 0,
      paid: 0,
    };
    for (const t of data?.tickets ?? []) {
      counts.all = (counts.all ?? 0) + 1;
      counts[t.state] = (counts[t.state] ?? 0) + 1;
    }
    return counts;
  }, [data?.tickets]);

  const paymentCounts = useMemo(() => {
    const counts = { all: 0, todo: 0, submitted: 0, review: 0, paid: 0, closed: 0 };
    for (const p of data?.payments ?? []) {
      counts.all += 1;
      if (p.state === 'submitted') {
        counts.submitted += 1;
        counts.todo += 1;
      } else if (p.state === 'review') {
        counts.review += 1;
        counts.todo += 1;
      } else if (p.state === 'paid') {
        counts.paid += 1;
      } else if (p.state === 'returned' || p.state === 'withdrawn') {
        counts.closed += 1;
      }
    }
    return counts;
  }, [data?.payments]);

  const tabOptions = useMemo(() => {
    const opts: {
      value: 'total' | 'tickets' | 'payments' | 'price';
      label: string;
      badge?: number;
    }[] = [
      { value: 'total', label: '汇总' },
      { value: 'tickets', label: '磅单' },
      {
        value: 'payments',
        label: '付款记录',
        badge: paymentCounts.todo > 0 ? paymentCounts.todo : undefined,
      },
    ];
    if (data?.access.owner) {
      const unpriced = ticketCounts.unpriced ?? 0;
      opts.push({
        value: 'price',
        label: '定价',
        badge: unpriced > 0 ? unpriced : undefined,
      });
    }
    return opts;
  }, [data?.access.owner, paymentCounts.todo, ticketCounts.unpriced]);

  const filteredTickets = useMemo(() => {
    const list = data?.tickets ?? [];
    if (ticketFilter === 'all') return list;
    return list.filter((t) => t.state === ticketFilter);
  }, [data?.tickets, ticketFilter]);

  const groupedTickets = useMemo(() => groups(filteredTickets), [filteredTickets]);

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
    setTicketLimit(30);
    setPaymentLimit(20);
  };

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
    >
      <PageHeader title="酒糟结算" onBack={() => router.back()} />

      {isOffline ? <OfflineBanner message="当前离线，联网后才能提交" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <LoadingState /> : null}

      {data ? (
        <>
          <SegmentedControl
            scrollable
            value={activeTab}
            options={tabOptions}
            onChange={setTab}
          />

          {!data.start ? (
            <View className="rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
              <Text variant="body-sm" tone="warning">
                财务尚未启用结算
              </Text>
            </View>
          ) : null}

          {activeTab !== 'price' ? (
            <SettlementFilterBar
              filters={filters}
              parties={data.parties}
              showPartyFilter
              today={businessToday}
              onChange={applyFilters}
              onOpenSheet={() => setFilterSheetOpen(true)}
            />
          ) : null}

          {activeTab === 'total' ? (
            <View className="gap-4">
              <SummaryCard
                summary={data.total}
                days={data.days}
                unpricedCount={ticketCounts.unpriced}
                onPressOverdue={
                  data.total.overdue > 0
                    ? () => {
                        setTicketFilter('open');
                        setTab('tickets');
                      }
                    : undefined
                }
              />

              <View>
                <SectionHeader title="各客户账务" />
                <View className="rounded-2xl border border-border bg-surface px-4">
                  {data.summary.length === 0 ? (
                    <EmptyState title="暂无客户账务" />
                  ) : (
                    data.summary.map((s, index) => (
                      <React.Fragment key={s.party}>
                        {index > 0 ? <Separator /> : null}
                        <CustomerSummaryRow
                          summary={s}
                          onPress={() => {
                            applyFilters({ ...filters, party: s.party });
                            setTab('tickets');
                          }}
                        />
                      </React.Fragment>
                    ))
                  )}
                </View>
              </View>
            </View>
          ) : null}

          {activeTab === 'tickets' ? (
            <View className="gap-3">
              <SegmentedControl
                scrollable
                size="sm"
                value={ticketFilter}
                onChange={(v) => {
                  setTicketFilter(v);
                  setTicketLimit(30);
                }}
                options={TICKET_FILTERS.map((value) => {
                  const count = ticketCounts[value] ?? 0;
                  return {
                    value,
                    label: status[value] ?? '全部',
                    badge: count > 0 ? count : undefined,
                  };
                })}
              />

              <View className="overflow-hidden rounded-2xl border border-border bg-surface px-4">
                {groupedTickets.length === 0 ? (
                  <EmptyState title="暂无磅单" />
                ) : (
                  groupedTickets.slice(0, ticketLimit).map((batch, batchIndex) => {
                    const first = batch[0];
                    if (!first) return null;
                    const batchKg = batch.reduce((n, t) => n + t.kg, 0);
                    const batchAmount = batch.reduce((n, t) => n + t.amount, 0);
                    return (
                      <View key={[first.party, first.day, first.cents].join('/')}>
                        {batchIndex > 0 ? <Separator /> : null}
                        <View className="-mx-4 flex-row flex-wrap items-center justify-between gap-2 bg-surface-secondary px-4 py-2.5">
                          <Text variant="caption" tone="secondary" className="font-medium">
                            {first.name} · {first.day} ·{' '}
                            {first.cents ? `${money(first.cents)}/吨` : '待定价'}
                          </Text>
                          <Text variant="caption" tone="secondary" tabular>
                            {batch.length} 车 · {tons(batchKg)}
                            {first.cents ? ` · ${money(batchAmount)}` : ''}
                          </Text>
                        </View>
                        {batch.map((t, rowIndex) => {
                          const canOpenPayment = t.paymentId > 0;
                          const rowInner = (
                            <>
                              <View className="flex-row items-center justify-between gap-2">
                                <View className="flex-1 flex-row flex-wrap items-center gap-2">
                                  <Text variant="body-strong" tabular>
                                    {t.plate}
                                  </Text>
                                  <StatusBadge
                                    label={`${status[t.state] ?? t.state}${t.overdue ? ' · 已逾期' : ''}`}
                                    tone={statusTone(t.state, t.overdue)}
                                  />
                                </View>
                                <View className="flex-row items-center gap-1">
                                  {t.cents ? (
                                    <Text variant="body-strong" tabular>
                                      {money(t.amount)}
                                    </Text>
                                  ) : null}
                                  {canOpenPayment ? (
                                    <ChevronRight size={16} color={c.foregroundTertiary} />
                                  ) : null}
                                </View>
                              </View>
                              <Text variant="caption" tone="secondary" tabular>
                                {t.site} / {t.number} · {tons(t.kg)}
                              </Text>
                            </>
                          );

                          return (
                            <React.Fragment key={t.id}>
                              {rowIndex > 0 ? <Separator /> : null}
                              {canOpenPayment ? (
                                <Pressable
                                  accessibilityRole="button"
                                  onPress={() => setSelectedPaymentId(t.paymentId)}
                                  className="gap-1 py-3 active:bg-surface-secondary"
                                >
                                  {rowInner}
                                </Pressable>
                              ) : (
                                <View className="gap-1 py-3">{rowInner}</View>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </View>
                    );
                  })
                )}
              </View>

              {groupedTickets.length > ticketLimit ? (
                <Button
                  label="加载更多"
                  variant="secondary"
                  onPress={() => setTicketLimit((prev) => prev + 30)}
                />
              ) : null}
            </View>
          ) : null}

          {activeTab === 'payments' ? (
            <View className="gap-3">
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
            </View>
          ) : null}

          {activeTab === 'price' && data.access.owner ? (
            <PricingView
              data={data}
              disabled={disabled}
              submitting={mutation.isPending}
              onSavePrice={({ party, day, cents }) =>
                runCommand({ action: 'price', party, day, cents })
              }
              onViewUnpriced={() => {
                setTicketFilter('unpriced');
                setTab('tickets');
              }}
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
