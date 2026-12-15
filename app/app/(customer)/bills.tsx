import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { Tabs, useLocalSearchParams } from 'expo-router';
import { ChevronRight, Square, SquareCheck } from 'lucide-react-native';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, StatusBadge } from '@/components/shared';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { useAppTabBarOptions } from '@/components/navigation';
import { useThemeColors } from '@/design-system';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { queryClient } from '@/lib/query';
import { generateIdempotencyKey, isConflictError, normalizeApiError } from '@/services/api';
import { useAuthStore } from '@/stores/auth';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { executeWithKey } from '@/features/settlement/api';
import { selectionValid } from '@/features/settlement/customer';
import {
  filterPayments,
  groupTicketsByDay,
  money,
  status,
  statusTone,
  tons,
  type PaymentStateFilter,
} from '@/features/settlement/format';
import { PaymentDetailSheet } from '@/features/settlement/PaymentDetailSheet';
import { PaymentForm, type Run } from '@/features/settlement/PaymentForm';
import { PaymentRow } from '@/features/settlement/Receipt';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from '@/features/settlement/SettlementFilterSheet';
import { SummaryCard } from '@/features/settlement/SummaryCard';
import type { Ticket } from '@/features/settlement/types';
import { useLedger } from '@/features/settlement/useLedger';

type ViewTab = 'tickets' | 'payments' | 'total';
type TicketFilterValue = 'open' | 'pending' | 'paid' | 'unpriced' | 'all';
type Command = { title: string; body: Record<string, unknown>; key: string };

const VIEWS: { value: ViewTab; label: string }[] = [
  { value: 'tickets', label: '我的磅单' },
  { value: 'payments', label: '付款记录' },
  { value: 'total', label: '账单汇总' },
];

const TICKET_FILTER_VALUES: TicketFilterValue[] = ['open', 'pending', 'paid', 'unpriced', 'all'];

const PAYMENT_FILTERS: { value: PaymentStateFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'todo', label: '处理中' },
  { value: 'paid', label: '已结清' },
  { value: 'closed', label: '已退回/撤回' },
];

export default function Bills() {
  const params = useLocalSearchParams<{
    view?: string;
    state?: string;
    ticket?: string;
    payment?: string;
    visit?: string;
  }>();

  const c = useThemeColors();
  const tabBar = useAppTabBarOptions();
  const version = useAuthStore((s) => s.sessionVersion);
  const { isOffline } = useNetworkStatus();
  const { businessToday } = useBeijingDayKey();

  const [tab, setTab] = useState<ViewTab>(() => {
    if (Number(params.payment) > 0) return 'payments';
    if (params.view === 'payments' || params.view === 'total' || params.view === 'tickets') {
      return params.view;
    }
    return 'tickets';
  });
  const [ticketFilter, setTicketFilter] = useState<TicketFilterValue>(() => {
    if (Number(params.ticket) > 0) return 'all';
    if (params.state && TICKET_FILTER_VALUES.includes(params.state as TicketFilterValue)) {
      return params.state as TicketFilterValue;
    }
    return 'open';
  });
  const [paymentFilter, setPaymentFilter] = useState<PaymentStateFilter>('all');
  const [focusTicketId, setFocusTicketId] = useState<number>(() => Number(params.ticket) || 0);
  const [focusPaymentId, setFocusPaymentId] = useState<number>(() => Number(params.payment) || 0);
  const [selectedPaymentId, setSelectedPaymentId] = useState<number | null>(
    () => Number(params.payment) || null,
  );
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [limit, setLimit] = useState(20);
  const [chosen, setChosen] = useState<Ticket[]>([]);
  const [paying, setPaying] = useState(false);
  const [paymentFormDirty, setPaymentFormDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [request, setRequest] = useState<Command>();
  const [uncertain, setUncertain] = useState<Command>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  const paramKey = [
    params.view ?? '',
    params.state ?? '',
    params.ticket ?? '',
    params.payment ?? '',
    params.visit ?? '',
  ].join('|');
  const [syncedParamKey, setSyncedParamKey] = useState(paramKey);
  if (syncedParamKey !== paramKey) {
    setSyncedParamKey(paramKey);
    const paramPayment = Number(params.payment) || 0;
    const paramTicket = Number(params.ticket) || 0;

    setPaying(false);
    setPaymentFormDirty(false);
    setDiscard(false);
    setChosen([]);
    setLimit(20);

    if (paramPayment > 0) {
      setTab('payments');
      setPaymentFilter('all');
      setFocusPaymentId(paramPayment);
      setSelectedPaymentId(paramPayment);
      setFocusTicketId(0);
    } else if (paramTicket > 0) {
      setTab('tickets');
      setTicketFilter('all');
      setFocusTicketId(paramTicket);
      setFocusPaymentId(0);
      setSelectedPaymentId(null);
    } else {
      if (params.view === 'payments' || params.view === 'total' || params.view === 'tickets') {
        setTab(params.view);
      }
      if (params.state && TICKET_FILTER_VALUES.includes(params.state as TicketFilterValue)) {
        setTicketFilter(params.state as TicketFilterValue);
      }
      setFocusTicketId(0);
      setFocusPaymentId(0);
      setSelectedPaymentId(null);
    }
  }

  const screenOptions = useMemo(
    () => ({ tabBarStyle: paying ? { display: 'none' as const } : tabBar.tabBarStyle }),
    [paying, tabBar.tabBarStyle],
  );

  const q = useLedger(from, to);
  const data = q.data;
  const sum = chosen.reduce((s, t) => s + t.amount, 0);
  const chosenKg = chosen.reduce((s, t) => s + t.kg, 0);
  const valid = !chosen.length || !data || selectionValid(chosen, data.tickets);
  const disabled = isOffline || busy || q.isFetching || Boolean(q.error) || !valid;

  if (!valid && !busy) {
    setChosen([]);
    setPaying(false);
    setPaymentFormDirty(false);
    setRequest(undefined);
    setConflict(true);
  }

  const handleExitPaying = () => {
    if (busy) return;
    if (paymentFormDirty) {
      setDiscard(true);
    } else {
      setPaying(false);
      setPaymentFormDirty(false);
    }
  };

  useEffect(() => {
    if (!paying) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) {
        if (paymentFormDirty) setDiscard(true);
        else {
          setPaying(false);
          setPaymentFormDirty(false);
        }
      }
      return true;
    });
    return () => listener.remove();
  }, [paying, busy, paymentFormDirty]);

  const resetScope = () => {
    if (chosen.length) toast.info('范围已改变，请重新选择磅单');
    setChosen([]);
    setFocusTicketId(0);
    setFocusPaymentId(0);
    setLimit(20);
    setPaying(false);
    setPaymentFormDirty(false);
  };

  const run: Run = (title, body) => {
    if (!disabled && !pending.current) setRequest({ title, body, key: generateIdempotencyKey() });
  };

  async function send(cmd: Command) {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setRequest(undefined);
    const current = () => useAuthStore.getState().sessionVersion === version;
    try {
      await executeWithKey(cmd.body, cmd.key);
      if (!current()) return;
      setUncertain(undefined);
      setChosen([]);
      setPaying(false);
      setPaymentFormDirty(false);
      setSelectedPaymentId(null);
      setFocusTicketId(0);
      setFocusPaymentId(0);
      setFrom('');
      setTo('');
      setLimit(20);
      if (cmd.body.action === 'submit') {
        setTab('payments');
        setPaymentFilter('all');
        toast.success('已提交，等待财务确认');
      } else {
        setTab('tickets');
        setTicketFilter('open');
        toast.success('已撤回，可重新选单');
      }
    } catch (e) {
      if (!current()) return;
      const err = normalizeApiError(e);
      if (isConflictError(err)) {
        setUncertain(undefined);
        setChosen([]);
        setPaying(false);
        setPaymentFormDirty(false);
        setSelectedPaymentId(null);
        setFocusTicketId(0);
        setFocusPaymentId(0);
        toast.warning('状态已变化，刷新后请重新选择');
      } else if (['network', 'timeout', 'server'].includes(err.kind)) {
        setUncertain(cmd);
        toast.warning('结果未确认，请先核对付款记录');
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

  const ticketCounts = useMemo(() => {
    const counts: Record<TicketFilterValue, number> = {
      open: 0,
      pending: 0,
      paid: 0,
      unpriced: 0,
      all: 0,
    };
    for (const t of data?.tickets ?? []) {
      counts.all += 1;
      if (t.state in counts) {
        const k = t.state as TicketFilterValue;
        counts[k] += 1;
      }
    }
    return counts;
  }, [data?.tickets]);

  const paymentTodoCount = useMemo(
    () =>
      (data?.payments ?? []).filter((p) => p.state === 'submitted' || p.state === 'review')
        .length,
    [data?.payments],
  );

  const tickets = useMemo(
    () =>
      (data?.tickets ?? []).filter(
        (t) =>
          (!focusTicketId || focusTicketId === t.id) &&
          (ticketFilter === 'all' || ticketFilter === t.state),
      ),
    [data?.tickets, focusTicketId, ticketFilter],
  );

  const dayGroups = useMemo(
    () => groupTicketsByDay(tickets.slice(0, limit)),
    [tickets, limit],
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

  const selectable = useMemo(() => tickets.filter((t) => t.state === 'open'), [tickets]);
  const overdueSelectable = useMemo(
    () => selectable.filter((t) => t.overdue),
    [selectable],
  );
  const chosenIds = useMemo(() => new Set(chosen.map((t) => t.id)), [chosen]);
  const total = data?.total;
  const canSelect =
    Boolean(data?.start) && tab === 'tickets' && !paying && ['all', 'open'].includes(ticketFilter);

  const allSelected = selectable.length > 0 && selectable.every((t) => chosenIds.has(t.id));
  const allOverdueSelected =
    overdueSelectable.length > 0 && overdueSelectable.every((t) => chosenIds.has(t.id));

  const toggleGroupSelection = (openRows: Ticket[]) => {
    const groupAllSelected = openRows.every((t) => chosenIds.has(t.id));
    if (groupAllSelected) {
      const removeIds = new Set(openRows.map((t) => t.id));
      setChosen((prev) => prev.filter((t) => !removeIds.has(t.id)));
    } else {
      const next = [...chosen];
      for (const t of openRows) {
        if (!chosenIds.has(t.id)) next.push(t);
      }
      setChosen(next);
    }
  };

  const applyDateFilters = (next: SettlementFilters) => {
    resetScope();
    setFrom(next.from);
    setTo(next.to);
  };

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
      footer={
        canSelect ? (
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              {chosen.length > 0 ? (
                <>
                  <Text variant="caption" tone="secondary" tabular>
                    已选 {chosen.length} 车 · {tons(chosenKg)}
                  </Text>
                  <Text variant="title-sm" tabular>
                    {money(sum)}
                  </Text>
                </>
              ) : (
                <Text variant="body-sm" tone="secondary">
                  勾选待付款磅单后上传凭证
                </Text>
              )}
            </View>
            <Button
              disabled={disabled || !chosen.length || Boolean(uncertain)}
              label={chosen.length ? '去上传凭证' : '去结算'}
              onPress={() => {
                setConflict(false);
                setPaymentFormDirty(false);
                setPaying(true);
              }}
            />
          </View>
        ) : undefined
      }
    >
      <PageHeader
        title={paying ? '提交付款凭证' : '酒糟账单'}
        onBack={paying ? handleExitPaying : undefined}
      />
      <Tabs.Screen options={screenOptions} />

      {conflict && !chosen.length ? (
        <View className="rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
          <Text variant="body-sm" tone="warning">
            磅单已变化，请重新选择
          </Text>
        </View>
      ) : null}

      {isOffline ? <OfflineBanner message="离线，暂不能提交或撤回" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? <LoadingState /> : null}

      {uncertain ? (
        <View className="gap-2 rounded-xl border border-warning-border bg-warning-subtle p-3.5">
          <Text variant="body-sm" tone="warning">
            上次操作结果未确认，请核对付款记录
          </Text>
          <Button
            label="核对付款记录"
            variant="secondary"
            size="sm"
            onPress={() => {
              setPaying(false);
              setPaymentFormDirty(false);
              setTab('payments');
              setFocusPaymentId(0);
              setFocusTicketId(0);
              setFrom('');
              setTo('');
              void q.refetch();
            }}
          />
          {tab === 'payments' ? (
            <View className="flex-row gap-2">
              <Button
                label="按原请求重试"
                size="sm"
                className="flex-1"
                disabled={disabled}
                onPress={() => setRequest(uncertain)}
              />
              <Button
                label="已完成核对"
                variant="ghost"
                size="sm"
                className="flex-1"
                disabled={busy}
                onPress={() => {
                  setUncertain(undefined);
                  setChosen([]);
                }}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {paying ? (
        <PaymentForm
          rows={chosen}
          run={run}
          disabled={disabled || Boolean(uncertain)}
          submitting={busy}
          onDirtyChange={setPaymentFormDirty}
        />
      ) : (
        <>
          <SegmentedControl
            value={tab}
            options={VIEWS.map((v) => ({
              ...v,
              badge: v.value === 'payments' && paymentTodoCount > 0 ? paymentTodoCount : undefined,
            }))}
            onChange={(v) => {
              resetScope();
              setTab(v);
            }}
          />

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

          {data?.start && tab === 'tickets' ? (
            <View className="gap-3">
              {focusTicketId > 0 ? (
                <Button
                  variant="ghost"
                  label="显示全部磅单"
                  onPress={() => {
                    setFocusTicketId(0);
                    setLimit(20);
                  }}
                />
              ) : (
                <SegmentedControl
                  scrollable
                  size="sm"
                  value={ticketFilter}
                  options={TICKET_FILTER_VALUES.map((value) => ({
                    value,
                    label: status[value] ?? '全部',
                    badge: ticketCounts[value] > 0 ? ticketCounts[value] : undefined,
                  }))}
                  onChange={(v) => {
                    resetScope();
                    setTicketFilter(v);
                  }}
                />
              )}

              {selectable.length > 0 ? (
                <View className="flex-row flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    label={allSelected ? '取消全选' : `全选待付 (${selectable.length})`}
                    onPress={() => setChosen(allSelected ? [] : selectable)}
                  />
                  {overdueSelectable.length > 0 ? (
                    <Button
                      variant={allOverdueSelected ? 'primary' : 'outline'}
                      size="sm"
                      disabled={busy}
                      label={`选逾期 (${overdueSelectable.length})`}
                      onPress={() => {
                        if (allOverdueSelected) {
                          const overdueIds = new Set(overdueSelectable.map((t) => t.id));
                          setChosen((prev) => prev.filter((t) => !overdueIds.has(t.id)));
                        } else {
                          toggleGroupSelection(overdueSelectable);
                        }
                      }}
                    />
                  ) : null}
                </View>
              ) : null}

              <View className="overflow-hidden rounded-2xl border border-border bg-surface px-4">
                {dayGroups.length === 0 ? (
                  <EmptyState title="暂无符合条件的磅单" />
                ) : (
                  dayGroups.map((group, groupIndex) => {
                    const groupSelected =
                      group.openTickets.length > 0 &&
                      group.openTickets.every((t) => chosenIds.has(t.id));
                    return (
                      <View key={group.day}>
                        {groupIndex > 0 ? <Separator /> : null}
                        <View className="-mx-4 flex-row items-center justify-between gap-2 bg-surface-secondary px-4 py-2.5">
                          <Text variant="caption" tone="secondary" tabular className="font-medium">
                            {group.day} · {group.tickets.length} 车 · {tons(group.totalKg)}
                          </Text>
                          {group.openTickets.length > 0 ? (
                            <Pressable
                              accessibilityRole="button"
                              disabled={busy}
                              onPress={() => toggleGroupSelection(group.openTickets)}
                              className="py-0.5 active:opacity-60"
                            >
                              <Text variant="caption" tone="brand" className="font-semibold">
                                {groupSelected ? '取消当日' : '全选当日'}
                              </Text>
                            </Pressable>
                          ) : group.totalAmount > 0 ? (
                            <Text variant="caption" tone="secondary" tabular>
                              {money(group.totalAmount)}
                            </Text>
                          ) : null}
                        </View>

                        {group.tickets.map((t, rowIndex) => {
                          const selected = chosenIds.has(t.id);
                          const Icon = selected ? SquareCheck : Square;
                          const canPress = t.state === 'open' || t.paymentId > 0;
                          return (
                            <React.Fragment key={t.id}>
                              {rowIndex > 0 ? <Separator /> : null}
                              <Pressable
                                className="gap-1.5 py-3.5 active:bg-surface-secondary"
                                accessibilityRole={
                                  t.state === 'open'
                                    ? 'checkbox'
                                    : t.paymentId
                                      ? 'button'
                                      : 'text'
                                }
                                accessibilityState={{ checked: selected }}
                                disabled={busy || !canPress}
                                onPress={() => {
                                  if (t.state === 'open') {
                                    setChosen(
                                      selected
                                        ? chosen.filter((x) => x.id !== t.id)
                                        : [...chosen, t],
                                    );
                                  } else if (t.paymentId > 0) {
                                    setSelectedPaymentId(t.paymentId);
                                  }
                                }}
                              >
                                <View className="flex-row items-center justify-between gap-2">
                                  <View className="flex-1 flex-row flex-wrap items-center gap-2">
                                    {t.state === 'open' ? (
                                      <Icon size={20} color={c.brandText} />
                                    ) : null}
                                    <Text variant="body-strong" tabular>
                                      {t.plate}
                                    </Text>
                                    <StatusBadge
                                      label={`${status[t.state] ?? t.state}${t.overdue ? ' · 已逾期' : ''}`}
                                      tone={statusTone(t.state, t.overdue)}
                                    />
                                  </View>
                                  <View className="flex-row items-center gap-1">
                                    {t.state !== 'unpriced' ? (
                                      <Text variant="body-strong" tabular>
                                        {money(t.amount)}
                                      </Text>
                                    ) : null}
                                    {t.state !== 'open' && t.paymentId > 0 ? (
                                      <ChevronRight size={16} color={c.foregroundTertiary} />
                                    ) : null}
                                  </View>
                                </View>
                                <Text variant="caption" tone="secondary" tabular>
                                  {t.number} · {tons(t.kg)}
                                  {t.state !== 'unpriced'
                                    ? ` × ${money(t.cents)}/吨`
                                    : ''}
                                </Text>
                              </Pressable>
                            </React.Fragment>
                          );
                        })}
                      </View>
                    );
                  })
                )}
              </View>
            </View>
          ) : null}

          {data?.start && tab === 'payments' ? (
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
                  options={PAYMENT_FILTERS.map((opt) => ({
                    ...opt,
                    badge:
                      opt.value === 'todo' && paymentTodoCount > 0 ? paymentTodoCount : undefined,
                  }))}
                  onChange={(v) => {
                    setPaymentFilter(v);
                    setLimit(20);
                  }}
                />
              )}

              <View className="rounded-2xl border border-border bg-surface px-4">
                {payments.length === 0 ? (
                  <EmptyState title="暂无付款记录" />
                ) : (
                  payments.slice(0, limit).map((p, index) => (
                    <React.Fragment key={p.id}>
                      {index > 0 ? <Separator /> : null}
                      <PaymentRow
                        payment={p}
                        onPress={() => setSelectedPaymentId(p.id)}
                      />
                    </React.Fragment>
                  ))
                )}
              </View>
            </View>
          ) : null}

          {data?.start && tab === 'total' && total ? (
            <SummaryCard
              summary={total}
              days={data.days}
              unpricedCount={ticketCounts.unpriced}
              title="过磅业务日汇总"
              onPressOverdue={
                total.overdue > 0
                  ? () => {
                      resetScope();
                      setTicketFilter('open');
                      setTab('tickets');
                    }
                  : undefined
              }
            />
          ) : null}

          {(tab === 'tickets' ? tickets.length : tab === 'payments' ? payments.length : 0) >
          limit ? (
            <Button
              label="加载更多"
              variant="secondary"
              onPress={() => setLimit((prev) => prev + 20)}
            />
          ) : null}
        </>
      )}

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
            void send({
              title: '',
              body,
              key: generateIdempotencyKey(),
            })
          }
        />
      ) : null}

      <ConfirmDialog
        visible={Boolean(request)}
        title={request?.title ?? ''}
        description={
          request?.body.action === 'submit' ? '提交后等待财务确认' : '撤回后需重新勾选磅单'
        }
        loading={busy}
        onCancel={() => setRequest(undefined)}
        onConfirm={() => {
          if (request) void send(request);
        }}
      />

      <ConfirmDialog
        visible={discard}
        title="放弃填写？"
        description="已添加的转账截图将被清除"
        destructive
        onCancel={() => setDiscard(false)}
        onConfirm={() => {
          setDiscard(false);
          setPaying(false);
          setPaymentFormDirty(false);
        }}
      />
    </ScreenScaffold>
  );
}
