import { generateIdempotencyKey, normalizeApiError } from '@/services/api';
import React, { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, Text, Separator, SegmentedControl } from '@/components/ui';
import { DateField, PageHeader, ScreenScaffold, SearchableSelect } from '@/components/shared';
import { OfflineBanner } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAuthStore } from '@/stores/auth';
import { beijingBusinessToday } from '@/features/weighbridge/time';
import { ledger, executeWithKey } from './api';
import { money, tons, status, cents, groups } from './format';
import { type Run } from './PaymentForm';
import { Receipt } from './Receipt';
import type { Summary, Ledger } from './types';

function Totals({ s }: { s: Summary }) {
  return (
    <View className="gap-1">
      <Text variant="title-sm">
        {s.name} · {s.count} 车 · {tons(s.kg)}
      </Text>
      <Text>待定价 {tons(s.unpriced)}</Text>
      <Text>
        待付款 {tons(s.openKg)} · {money(s.open)}
      </Text>
      {s.overdueKg ? (
        <Text tone="danger">
          其中逾期 {tons(s.overdueKg)} · {money(s.overdue)}
        </Text>
      ) : null}
      <Text>
        待确认 {tons(s.pendingKg)} · {money(s.pending)}
      </Text>
      <Text>
        已结清 {tons(s.paidKg)} · {money(s.paid)}
      </Text>
      <Text tone="success">实际到账 {money(s.received)}</Text>
    </View>
  );
}

function Prices({ data, run, disabled }: { data: Ledger; run: Run; disabled: boolean }) {
  const [party, setParty] = useState('');
  const [day, setDay] = useState(beijingBusinessToday);
  const [value, set] = useState('');
  const customer = data.parties.find((p) => p.code === party);
  return (
    <>
      <SearchableSelect
        title="定价客户"
        placeholder="统一价"
        options={data.parties.map((p) => ({ value: p.code, label: p.name, subtitle: p.code }))}
        clearable
        value={party || undefined}
        onChange={(v) => setParty(v ?? '')}
      />
      <Text>生效业务日</Text>
      <DateField value={day} onChange={setDay} />
      <Input label="单价（元/吨）" keyboardType="decimal-pad" value={value} onChangeText={set} />
      <Button
        label="保存单价"
        disabled={disabled || !cents(value)}
        onPress={() =>
          run(
            (customer?.name ?? '统一价') +
              ' · ' +
              day +
              ' 起 ' +
              money(cents(value)) +
              '/吨，确认修改未付款磅单价格？',
            { action: 'price', party, day, cents: cents(value) },
          )
        }
      />
      {data.prices
        .filter((p) => p.party === party || !p.party)
        .map((p) => (
          <Text key={p.party + p.day}>
            {p.day} 起 · {p.party ? '专属价' : '统一价'} · {money(p.cents)}/吨
          </Text>
        ))}
    </>
  );
}

function Tickets({ data }: { data: Ledger }) {
  const [filter, setFilter] = useState('all');
  const [limit, more] = useState(30);
  const rows = data.tickets.filter((t) => filter === 'all' || t.state === filter);
  const grouped = groups(rows);
  return (
    <>
      <SegmentedControl
        scrollable
        value={filter}
        onChange={(v) => {
          setFilter(v);
          more(30);
        }}
        options={['all', 'open', 'unpriced', 'pending', 'paid'].map((value) => ({
          value,
          label: status[value] ?? '全部',
        }))}
      />
      {!rows.length ? <Text>暂无磅单</Text> : null}
      {grouped.slice(0, limit).map((batch) => {
        const first = batch[0];
        if (!first) return null;
        return (
          <View key={[first.party, first.day, first.cents].join('/')} className="gap-2">
            <Separator />
            <Text variant="body-strong">
              {first.name} · {first.day} · {first.cents ? money(first.cents) + '/吨' : '待定价'}
            </Text>
            <Text>
              {batch.length} 车 · {tons(batch.reduce((n, t) => n + t.kg, 0))}{' '}
              {first.cents ? money(batch.reduce((n, t) => n + t.amount, 0)) : ''}
            </Text>
            {batch.map((t) => {
              return (
                <View key={t.id} className="py-2">
                  <Text variant="body-strong">
                    {t.plate} · {tons(t.kg)} {t.cents ? money(t.amount) : ''}
                  </Text>
                  <Text variant="body-sm" tone={t.overdue ? 'danger' : 'secondary'}>
                    {t.site} / {t.number} · {status[t.state]}
                    {t.overdue ? ' · 已逾期' : ''}
                  </Text>
                </View>
              );
            })}
          </View>
        );
      })}
      {grouped.length > limit ? (
        <Button label="加载更多" variant="secondary" onPress={() => more(limit + 30)} />
      ) : null}
    </>
  );
}

export default function SettlementScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ pending?: string; payment?: string; price?: string }>();
  const user = useAuthStore((s) => s.user);
  const version = useAuthStore((s) => s.sessionVersion);
  const [tab, setTab] = useState(
    params.pending === '1'
      ? 'payments'
      : params.price === '1' && user?.roles.some((r) => r.roleCode === 'DG_OWNER')
        ? 'price'
        : 'total',
  );
  const [filters, update] = useState({ party: '', from: '', to: '' });
  const [limit, more] = useState(20);
  const { isOffline } = useNetworkStatus();
  const q = useQuery({
    queryKey: ['grain-settlement', version, user?.id, filters],
    queryFn: () => ledger(filters),
    retry: false,
    gcTime: 0,
  });
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const current = () => useAuthStore.getState().sessionVersion === version;
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => {
      const payload = JSON.stringify(body);
      if (attempt.current?.payload !== payload)
        attempt.current = { payload, key: generateIdempotencyKey() };
      return executeWithKey(body, attempt.current.key);
    },
    retry: false,
    onSuccess: async () => {
      attempt.current = null;
      if (!current()) return;
      await q.refetch();
      if (current()) Alert.alert('操作成功');
    },
    onError: (e) => {
      if (!current()) return;
      const error = normalizeApiError(e);
      const uncertain = ['timeout', 'server', 'network'].includes(error.kind);
      if (!uncertain) attempt.current = null;
      void q.refetch();
      Alert.alert(uncertain ? '请先核对付款记录或单价' : '操作失败', error.message);
    },
  });
  const disabled = isOffline || mutation.isPending || q.isFetching || !!q.error;
  const run: Run = (title, input) => {
    if (!disabled)
      Alert.alert(title, undefined, [
        { text: '取消', style: 'cancel' },
        { text: '确认', onPress: () => current() && mutation.mutate(input) },
      ]);
  };
  const data = q.data;
  const [pendingOnly, filterPending] = useState(params.pending === '1');
  const [focus, focusPayment] = useState(Number(params.payment) || 0);
  const payments =
    data?.payments.filter(
      (p) =>
        (!pendingOnly || p.state === 'review' || p.state === 'submitted') && (!focus || p.id === focus),
    ) ?? [];
  const options = [
    { value: 'total', label: '汇总' },
    { value: 'tickets', label: '磅单' },
    { value: 'payments', label: '付款记录' },
  ];
  if (data?.access.owner) options.push({ value: 'price', label: '定价' });
  return (
    <ScreenScaffold
      scroll
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
    >
      <PageHeader title="酒糟结算" onBack={() => router.back()} />
      {isOffline ? <OfflineBanner message="当前离线，联网后才能提交" /> : null}
      {q.error ? (
        <>
          <Text tone="danger">{q.error.message}</Text>
          <Button label="重试" onPress={() => void q.refetch()} />
        </>
      ) : null}
      {q.isPending ? <Text>加载中…</Text> : null}
      {data ? (
        <>
          <SegmentedControl
            scrollable
            value={tab}
            options={options}
            onChange={(v) => {
              setTab(v);
            }}
          />
          {!data.start ? <Text tone="warning">财务尚未启用结算</Text> : null}
          {tab !== 'price' ? (
            <>
              <SearchableSelect
                placeholder="全部客户"
                clearable
                value={filters.party || undefined}
                onChange={(v) => update({ ...filters, party: v ?? '' })}
                options={data.parties.map((p) => ({
                  value: p.code,
                  label: p.name,
                  subtitle: p.code,
                }))}
              />

              <View className="flex-row gap-2">
                <DateField
                  className="flex-1"
                  placeholder="起始日期"
                  maxDate={filters.to || undefined}
                  clearable
                  value={filters.from}
                  onChange={(from) => {
                    more(20);
                    update({ ...filters, from });
                  }}
                />
                <DateField
                  className="flex-1"
                  placeholder="截止日期"
                  minDate={filters.from || undefined}
                  clearable
                  value={filters.to}
                  onChange={(to) => {
                    more(20);
                    update({ ...filters, to });
                  }}
                />
              </View>
              {data.total.overdue ? (
                <Text tone="danger">
                  逾期未付 {money(data.total.overdue)} · 账期 {data.days} 天
                </Text>
              ) : null}
            </>
          ) : null}
          {tab === 'total' ? (
            <>
              <Totals s={data.total} />
              {data.summary.map((s) => (
                <View key={s.party} className="gap-2">
                  <Separator />
                  <Totals s={s} />
                  <Button
                    variant="outline"
                    label="查看磅单"
                    onPress={() => {
                      update({ ...filters, party: s.party });
                      setTab('tickets');
                    }}
                  />
                </View>
              ))}
            </>
          ) : null}
          {tab === 'price' && data.access.owner ? (
            <Prices data={data} run={run} disabled={disabled} />
          ) : null}
          {tab === 'tickets' ? (
            <>
              <Tickets data={data} />
            </>
          ) : null}
          {tab === 'payments' ? (
            <>
              {pendingOnly || focus ? (
                <Button
                  variant="ghost"
                  label="显示全部付款记录"
                  onPress={() => {
                    filterPending(false);
                    focusPayment(0);
                  }}
                />
              ) : null}
              {!payments.length ? <Text>暂无付款记录</Text> : null}
              {payments.slice(0, limit).map((p) => (
                <Receipt
                  key={p.id + '-' + p.state}
                  initiallyExpanded={!!focus}
                  p={p}
                  access={data.access}
                  run={run}
                  disabled={disabled}
                />
              ))}
              {payments.length > limit ? (
                <Button variant="secondary" label="加载更多" onPress={() => more(limit + 20)} />
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </ScreenScaffold>
  );
}
