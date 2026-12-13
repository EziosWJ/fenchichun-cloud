import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { Tabs, useLocalSearchParams } from 'expo-router';
import { Square, SquareCheck } from 'lucide-react-native';
import { Button, Text, SegmentedControl } from '@/components/ui';
import { DateField, ScreenScaffold, PageHeader } from '@/components/shared';
import { ConfirmDialog, ErrorState, OfflineBanner, LoadingState, toast } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAppTabBarOptions } from '@/components/navigation';
import { useThemeColors } from '@/design-system';
import { queryClient } from '@/lib/query';
import { generateIdempotencyKey, isConflictError, normalizeApiError } from '@/services/api';
import { useAuthStore } from '@/stores/auth';
import { executeWithKey } from '@/features/settlement/api';
import { PaymentForm, type Run } from '@/features/settlement/PaymentForm';
import { Receipt } from '@/features/settlement/Receipt';
import { useLedger } from '@/features/settlement/useLedger';
import { selectionValid } from '@/features/settlement/customer';
import { money, status, tons } from '@/features/settlement/format';
import type { Ticket } from '@/features/settlement/types';

const views = [
  { value: 'tickets', label: '我的磅单' },
  { value: 'payments', label: '付款记录' },
  { value: 'total', label: '账单汇总' },
];
const filters = ['open', 'pending', 'paid', 'unpriced', 'all'].map((value) => ({
  value,
  label: status[value] ?? '全部',
}));
type Command = { title: string; body: Record<string, unknown>; key: string };
export default function Bills() {
  const params = useLocalSearchParams<{
    view?: string;
    state?: string;
    ticket?: string;
    payment?: string;
    visit?: string;
  }>();
  return <LedgerView key={JSON.stringify(params)} {...params} />;
}

function LedgerView({
  view,
  state,
  ticket,
  payment,
}: {
  view?: string;
  state?: string;
  ticket?: string;
  payment?: string;
}) {
  const c = useThemeColors();
  const tabBar = useAppTabBarOptions();
  const version = useAuthStore((s) => s.sessionVersion);
  const { isOffline } = useNetworkStatus();
  const [tab, change] = useState(
    payment ? 'payments' : (views.find((v) => v.value === view)?.value ?? 'tickets'),
  );
  const [filter, filterBy] = useState(
    ticket ? 'all' : (filters.find((v) => v.value === state)?.value ?? 'open'),
  );
  const [focus, setFocus] = useState(Number(ticket || payment) || 0);
  const [from, start] = useState('');
  const [to, end] = useState('');
  const [limit, more] = useState(20);
  const [chosen, choose] = useState<Ticket[]>([]);
  const [paying, pay] = useState(false);
  const [conflict, report] = useState(false);
  const screenOptions = React.useMemo(
    () => ({ tabBarStyle: paying ? { display: 'none' as const } : tabBar.tabBarStyle }),
    [paying, tabBar.tabBarStyle],
  );
  const [confirm, ask] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [request, setRequest] = useState<Command>();
  const [uncertain, retry] = useState<Command>();
  const [busy, lock] = useState(false);
  const pending = useRef(false);
  const q = useLedger(from, to);
  const data = q.data;
  const sum = chosen.reduce((s, t) => s + t.amount, 0);
  const valid = !chosen.length || !data || selectionValid(chosen, data.tickets);
  const disabled = isOffline || busy || q.isFetching || !!q.error || !valid;
  function reset() {
    if (chosen.length) toast.info('范围已改变，请重新选择磅单');
    choose([]);
    setFocus(0);
    more(20);
    ask(false);
    pay(false);
  }
  if (!valid && !busy) {
    choose([]);
    pay(false);
    ask(false);
    setRequest(undefined);
    report(true);
  }

  useEffect(() => {
    if (!paying) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) setDiscard(true);
      return true;
    });
    return () => listener.remove();
  }, [paying, busy]);
  const run: Run = (title, body) => {
    if (!disabled && !pending.current) setRequest({ title, body, key: generateIdempotencyKey() });
  };
  async function send(cmd: Command) {
    if (disabled || pending.current) return;
    pending.current = true;
    lock(true);
    setRequest(undefined);
    const current = () => useAuthStore.getState().sessionVersion === version;
    try {
      await executeWithKey(cmd.body, cmd.key);
      if (!current()) return;
      retry(undefined);
      choose([]);
      pay(false);
      setFocus(0);
      start('');
      end('');
      more(20);
      if (cmd.body.action === 'submit') {
        change('payments');
        toast.success('已提交，等待财务确认');
      } else {
        change('tickets');
        filterBy('open');
        toast.success('已撤回，可重新选单');
      }
    } catch (e) {
      if (!current()) return;
      const err = normalizeApiError(e);
      if (isConflictError(err)) {
        retry(undefined);
        choose([]);
        pay(false);
        setFocus(0);
        toast.warning('状态已变化，刷新后请重新选择');
      } else if (['network', 'timeout', 'server'].includes(err.kind)) {
        retry(cmd);
        toast.warning('结果未确认，请先核对付款记录');
      } else {
        retry(undefined);
        toast.error(err.message);
      }
    } finally {
      if (current()) {
        await Promise.all(
          ['grain-settlement', 'messages'].map((key) =>
            queryClient.invalidateQueries({ queryKey: [key] }),
          ),
        );
        lock(false);
      }
      pending.current = false;
    }
  }
  const tickets = (data?.tickets ?? []).filter(
    (t) => (!focus || focus === t.id) && (filter === 'all' || filter === t.state),
  );
  const payments = (data?.payments ?? []).filter((p) => !focus || focus === p.id);
  const selectable = tickets.filter((t) => t.state === 'open');
  const ids = new Set(chosen.map((t) => t.id));
  const total = data?.total;
  const canSelect = !!data?.start && tab === 'tickets' && !paying && ['all', 'open'].includes(filter);
  return (
    <ScreenScaffold
      scroll
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
      footer={
        canSelect ? (
          <Button
            disabled={disabled || !chosen.length || !!uncertain}
            label={chosen.length ? '确认 ' + chosen.length + ' 车 · ' + money(sum) : '请选择待付款磅单'}
            onPress={() => ask(true)}
          />
        ) : undefined
      }
    >
      <PageHeader
        title={paying ? '提交付款凭证' : '酒糟账单'}
        onBack={
          paying
            ? () => {
                if (!busy) setDiscard(true);
              }
            : undefined
        }
      />
      <Tabs.Screen options={screenOptions} />
      {conflict && !chosen.length ? <Text tone="warning">磅单已变化，请重新选择</Text> : null}
      {isOffline ? <OfflineBanner message="离线，暂不能提交或撤回" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? <LoadingState /> : null}
      {uncertain ? (
        <View className="gap-2 bg-warning-subtle p-3 rounded-xl">
          <Text tone="warning">上次操作结果未确认，请核对付款记录</Text>
          <Button
            label="核对付款记录"
            variant="secondary"
            onPress={() => {
              pay(false);
              change('payments');
              setFocus(0);
              start('');
              end('');
              void q.refetch();
            }}
          />
          {tab === 'payments' ? (
            <>
              <Button label="按原请求重试" disabled={disabled} onPress={() => setRequest(uncertain)} />
              <Button
                label="已完成核对"
                variant="ghost"
                disabled={busy}
                onPress={() => {
                  retry(undefined);
                  choose([]);
                }}
              />
            </>
          ) : null}
        </View>
      ) : null}
      {paying ? (
        <PaymentForm rows={chosen} run={run} disabled={disabled || !!uncertain} />
      ) : (
        <>
          <SegmentedControl
            value={tab}
            options={views}
            onChange={(v) => {
              reset();
              change(v);
            }}
          />
          {focus ? <Button variant="ghost" label="显示全部记录" onPress={reset} /> : null}
          <View className="flex-row gap-2">
            <DateField
              className="flex-1"
              value={from}
              maxDate={to || undefined}
              clearable
              placeholder="起始日期"
              onChange={(v) => {
                reset();
                start(v);
              }}
            />
            <DateField
              className="flex-1"
              value={to}
              minDate={from || undefined}
              clearable
              placeholder="截止日期"
              onChange={(v) => {
                reset();
                end(v);
              }}
            />
          </View>
          {data && !data.start ? <Text tone="warning">尚未启用结算</Text> : null}
          {data?.start && tab === 'tickets' ? (
            <>
              <SegmentedControl
                scrollable
                value={filter}
                options={filters}
                onChange={(v) => {
                  reset();
                  filterBy(v);
                }}
              />
              <View className="rounded-2xl bg-surface px-4">
                {selectable.length ? (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    label={
                      chosen.length === selectable.length
                        ? '取消全选'
                        : '全选可付款 ' + selectable.length + ' 车'
                    }
                    onPress={() => choose(chosen.length === selectable.length ? [] : selectable)}
                  />
                ) : null}
                {tickets.slice(0, limit).map((t) => {
                  const selected = ids.has(t.id);
                  const Icon = selected ? SquareCheck : Square;
                  return (
                    <Pressable
                      key={t.id}
                      className="border-b border-border py-4 gap-2 active:bg-surface-secondary"
                      accessibilityRole={
                        t.state === 'open' ? 'checkbox' : t.paymentId ? 'button' : 'text'
                      }
                      accessibilityState={{ checked: selected }}
                      disabled={busy || (t.state !== 'open' && !t.paymentId)}
                      onPress={() => {
                        if (t.state === 'open')
                          choose(selected ? chosen.filter((x) => x.id !== t.id) : [...chosen, t]);
                        else {
                          reset();
                          setFocus(t.paymentId);
                          change('payments');
                        }
                      }}
                    >
                      <View className="flex-row flex-wrap items-center gap-2">
                        {t.state === 'open' ? <Icon size={21} color={c.brandText} /> : null}
                        <Text variant="body-strong" className="grow">
                          {t.plate}
                        </Text>
                        <Text tone={t.overdue ? 'danger' : 'brand'}>
                          {status[t.state]}
                          {t.overdue ? ' · 已逾期' : ''}
                        </Text>
                      </View>
                      <Text variant="caption" tone="secondary">
                        {t.day} · {t.number}
                      </Text>
                      <Text tabular>
                        {tons(t.kg)}
                        {t.state !== 'unpriced'
                          ? ' × ' + money(t.cents) + '/吨 = ' + money(t.amount)
                          : ''}
                      </Text>
                    </Pressable>
                  );
                })}
                {!tickets.length ? <Text className="py-5">暂无符合条件的磅单</Text> : null}
              </View>
            </>
          ) : null}
          {data?.start && tab === 'payments' ? (
            <View className="rounded-2xl bg-surface p-4 gap-3">
              {payments.slice(0, limit).map((p) => (
                <Receipt
                  key={p.id + '-' + p.state}
                  p={p}
                  initiallyExpanded={!!focus}
                  access={data.access}
                  disabled={disabled || !!uncertain}
                  run={run}
                />
              ))}
              {!payments.length ? <Text>暂无付款记录</Text> : null}
            </View>
          ) : null}
          {data?.start && tab === 'total' && total ? (
            <View className="rounded-2xl bg-surface p-4 gap-4">
              <Text variant="title-sm">
                过磅业务日 · {total.count} 车 · {tons(total.kg)}
              </Text>
              <Text tabular>
                待定价 {data.tickets.filter((t) => t.state === 'unpriced').length} 车 ·{' '}
                {tons(total.unpriced)}
              </Text>
              <Text tabular>
                待付款 {tons(total.openKg)} · {money(total.open)}
              </Text>
              <Text tone="danger" tabular>
                其中逾期 {tons(total.overdueKg)} · {money(total.overdue)}
              </Text>
              <Text tabular>
                待确认 {tons(total.pendingKg)} · {money(total.pending)}
              </Text>
              <Text tabular>
                已结清 {tons(total.paidKg)} · {money(total.paid)}
              </Text>
              <Text variant="title-sm" tabular>
                实际到账（到账日） {money(total.received)}
              </Text>
            </View>
          ) : null}
          {(tab === 'tickets' ? tickets.length : tab === 'payments' ? payments.length : 0) > limit ? (
            <Button label="加载更多" variant="secondary" onPress={() => more(limit + 20)} />
          ) : null}
        </>
      )}
      <ConfirmDialog
        visible={confirm}
        title="确认结算金额"
        description={chosen.length + ' 车 · ' + money(sum)}
        confirmLabel="添加付款凭证"
        onCancel={() => ask(false)}
        onConfirm={() => {
          ask(false);
          if (!disabled) pay(true);
        }}
      />
      <ConfirmDialog
        visible={!!request}
        title={request?.title ?? ''}
        description={request?.body.action === 'submit' ? '提交后等待财务确认' : '撤回后需重新勾选磅单'}
        onCancel={() => setRequest(undefined)}
        onConfirm={() => {
          if (request) void send(request);
        }}
      />
      <ConfirmDialog
        visible={discard}
        title="放弃填写？"
        description="已添加的转账截图将被清除"
        onCancel={() => setDiscard(false)}
        onConfirm={() => {
          setDiscard(false);
          pay(false);
        }}
      />
    </ScreenScaffold>
  );
}
