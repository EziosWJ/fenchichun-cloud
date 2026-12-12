import React, { useState } from 'react';
import { Alert, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, Text, Separator, SegmentedControl } from '@/components/ui';
import {
  BottomSheetModal,
  DateField,
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
} from '@/components/shared';
import { OfflineBanner } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAuthStore } from '@/stores/auth';
import { beijingBusinessToday } from '@/features/weighbridge/time';
import { ledger, execute } from './api';
import { money, tons, status, cents, groups } from './format';
import { PaymentForm, type Run } from './PaymentForm';
import { Receipt } from './Receipt';
import type { Summary, Ledger, Ticket } from './types';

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

function Tickets({
  data,
  selected,
  set,
}: {
  data: Ledger;
  selected: number[];
  set: React.Dispatch<React.SetStateAction<number[]>>;
}) {
  const [filter, setFilter] = useState('all');
  const [limit, more] = useState(30);
  const rows = data.tickets.filter((t) => filter === 'all' || t.state === filter);
  const available = rows.filter((t) => t.state === 'open');
  const chosen = new Set(selected);
  const all = available.every((t) => chosen.has(t.id));
  const grouped = groups(rows);
  function toggle(t: Ticket) {
    set((prev) => (prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]));
  }
  return (
    <>
      <SegmentedControl
        scrollable
        value={filter}
        onChange={(v) => {
          setFilter(v);
          set([]);
        }}
        options={['all', 'open', 'unpriced', 'pending', 'paid'].map((value) => ({
          value,
          label: status[value] ?? '全部',
        }))}
      />
      {data.access.customer && available.length ? (
        <Button
          variant="outline"
          label={all ? '取消全选' : '全选待付款（' + available.length + ' 车）'}
          onPress={() => set(all ? [] : available.map((t) => t.id))}
        />
      ) : null}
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
              const enabled = data.access.customer && t.state === 'open';
              const checked = chosen.has(t.id);
              return (
                <Pressable
                  accessibilityRole={enabled ? 'checkbox' : 'text'}
                  accessibilityState={{ checked }}
                  key={t.id}
                  disabled={!enabled}
                  onPress={() => toggle(t)}
                  className={checked ? 'rounded-xl bg-brand-subtle p-3' : 'py-2'}
                >
                  <Text variant="body-strong">
                    {enabled ? (checked ? '☑  ' : '☐  ') : ''}
                    {t.plate} · {tons(t.kg)} {t.cents ? money(t.amount) : ''}
                  </Text>
                  <Text variant="body-sm" tone={t.overdue ? 'danger' : 'secondary'}>
                    {t.site} / {t.number} · {status[t.state]}
                    {t.overdue ? ' · 已逾期' : ''}
                  </Text>
                </Pressable>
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
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const customer = user?.roles.some((r) => r.roleCode === 'DG_CUSTOMER');
  const [tab, setTab] = useState(customer ? 'tickets' : 'total');
  const [filters, update] = useState({ party: '', from: '', to: '' });
  const [limit, more] = useState(20);
  const [selected, setSelected] = useState<number[]>([]);
  const [paying, setPaying] = useState(false);
  function clearSelection() {
    setSelected([]);
    setPaying(false);
  }
  const { isOffline } = useNetworkStatus();
  const q = useQuery({
    queryKey: ['grain-settlement', user?.id, filters],
    queryFn: () => ledger(filters),
    retry: false,
    gcTime: 0,
  });
  const mutation = useMutation({
    mutationFn: execute,
    retry: false,
    onSuccess: async () => {
      clearSelection();
      await q.refetch();
      Alert.alert('操作成功');
    },
    onError: (e) => Alert.alert('操作失败', e.message),
  });
  const disabled = isOffline || mutation.isPending || q.isFetching || !!q.error;
  const run: Run = (title, input) => {
    if (!disabled)
      Alert.alert(title, undefined, [
        { text: '取消', style: 'cancel' },
        { text: '确认', onPress: () => mutation.mutate(input) },
      ]);
  };
  const data = q.data;
  const chosen = new Set(selected);
  const picked = data?.tickets.filter((t) => chosen.has(t.id) && t.state === 'open') ?? [];
  const selectionChanged = picked.length !== selected.length;
  const total = picked.reduce((sum, t) => sum + t.amount, 0);
  const options = [
    { value: 'total', label: '汇总' },
    { value: 'tickets', label: '磅单' },
    { value: 'payments', label: '付款记录' },
  ];
  if (data?.access.owner) options.push({ value: 'price', label: '定价' });
  return (
    <ScreenScaffold
      footer={
        customer && tab === 'tickets' && selected.length > 0 ? (
          <Button
            label={
              selectionChanged
                ? '磅单已变化，重新选择'
                : '提交付款 · ' + picked.length + ' 车 · ' + money(total)
            }
            disabled={disabled}
            onPress={() => (selectionChanged ? clearSelection() : setPaying(true))}
          />
        ) : undefined
      }
      scroll
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
    >
      <PageHeader
        title={customer ? '我的酒糟账单' : '酒糟结算'}
        onBack={customer ? undefined : () => router.back()}
        rightSlot={
          customer ? (
            <Button variant="ghost" label="退出登录" onPress={() => void signOut()} />
          ) : null
        }
      />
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
              clearSelection();
              setTab(v);
            }}
          />
          {!data.start ? <Text tone="warning">财务尚未启用结算</Text> : null}
          {tab !== 'price' ? (
            <>
              {!customer ? (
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
              ) : null}
              <View className="flex-row gap-2">
                <DateField
                  className="flex-1"
                  placeholder="起始日期"
                  maxDate={filters.to || undefined}
                  clearable
                  value={filters.from}
                  onChange={(from) => {
                    clearSelection();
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
                    clearSelection();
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
              {!customer
                ? data.summary.map((s) => (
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
                  ))
                : null}
            </>
          ) : null}
          {tab === 'price' && data.access.owner ? (
            <Prices data={data} run={run} disabled={disabled} />
          ) : null}
          {tab === 'tickets' ? (
            <>
              <Tickets data={data} selected={selected} set={setSelected} />
              {customer && picked.length && !selectionChanged ? (
                <BottomSheetModal
                  title="付款凭证"
                  visible={paying}
                  onClose={() => setPaying(false)}
                >
                  <PaymentForm
                    key={picked.map((t) => t.id + '-' + t.amount).join(',')}
                    rows={picked}
                    run={run}
                    disabled={disabled}
                  />
                </BottomSheetModal>
              ) : null}
            </>
          ) : null}
          {tab === 'payments' ? (
            <>
              {!data.payments.length ? <Text>暂无付款记录</Text> : null}
              {data.payments.slice(0, limit).map((p) => (
                <Receipt
                  key={p.id + '-' + p.state}
                  p={p}
                  access={data.access}
                  run={run}
                  disabled={disabled}
                />
              ))}
              {data.payments.length > limit ? (
                <Button variant="secondary" label="加载更多" onPress={() => more(limit + 20)} />
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </ScreenScaffold>
  );
}
