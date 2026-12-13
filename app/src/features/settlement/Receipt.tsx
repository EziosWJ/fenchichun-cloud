import { useAuthStore } from '@/stores/auth';
import React, { useState } from 'react';
import { View, Image } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Button, Input, Text, Separator } from '@/components/ui';
import { DateField } from '@/components/shared';
import { beijingToday, beijingDateOf } from '@/features/weighbridge/time';
import { proof } from './api';
import type { Payment, Access } from './types';
import type { Run } from './PaymentForm';
import { money, tons, status, proofUri } from './format';

function Screenshot({ id }: { id: number }) {
  const version = useAuthStore((s) => s.sessionVersion);
  const [show, set] = useState(false);
  const q = useQuery({
    queryKey: ['settlement-proof', version, id],
    queryFn: () => proof(id),
    enabled: show,
    gcTime: 0,
    retry: false,
  });
  return (
    <>
      <Button variant="outline" label={show ? '收起截图' : '查看截图'} onPress={() => set(!show)} />
      {show && q.data ? (
        <Image
          accessibilityLabel="付款截图"
          className="w-full h-96"
          resizeMode="contain"
          source={{ uri: proofUri(q.data.proof) }}
        />
      ) : null}
      {show && q.isFetching ? <Text>加载中…</Text> : null}
      {show && q.error ? <Text tone="danger">{q.error.message}</Text> : null}
    </>
  );
}

export function Receipt({
  initiallyExpanded = false,
  p,
  access,
  disabled,
  run,
}: {
  initiallyExpanded?: boolean;
  p: Payment;
  access: Access;
  disabled: boolean;
  run: Run;
}) {
  const [expanded, set] = useState(initiallyExpanded);
  const [reason, setReason] = useState('');
  const [transfers, update] = useState(p.transfers.map((t) => ({ id: t.id, serial: '', received: '' })));
  function patch(index: number, value: Partial<(typeof transfers)[number]>) {
    update((prev) => prev.map((v, i) => (i === index ? { ...v, ...value } : v)));
  }
  function action(label: string, name: string, blocked = false) {
    return (
      <Button
        label={label}
        variant={name === 'confirm' || name === 'review' ? 'primary' : 'outline'}
        disabled={disabled || blocked}
        onPress={() =>
          run('确认' + label + '？', {
            action: name,
            paymentId: p.id,
            reason,
            ...(name === 'confirm' ? { transfers } : {}),
          })
        }
      />
    );
  }
  return (
    <View className="gap-2">
      <Separator />
      <Text variant="body-strong">
        {p.name} · 凭证 {p.id} · {status[p.state]}
      </Text>
      <Text>
        {beijingDateOf(p.createdAt)} · {p.lines.length} 车 ·{' '}
        {money(p.transfers.reduce((n, t) => n + t.amount, 0))}
      </Text>
      {p.reason ? <Text tone="warning">{p.reason}</Text> : null}
      {p.changed ? <Text tone="danger">磅单已变化，请核对后处理</Text> : null}
      <Button
        variant="secondary"
        label={expanded ? '收起' : '查看明细'}
        onPress={() => set(!expanded)}
      />
      {expanded ? (
        <>
          {p.lines.map((t) => (
            <Text key={t.id}>
              {t.day} · {t.site} / {t.number} · {t.plate} · {tons(t.kg)} × {money(t.cents)} ={' '}
              {money(t.amount)}
            </Text>
          ))}
          {access.finance && p.account ? <Text>收款账户标识 {p.account}</Text> : null}
          {p.transfers.map((t, i) => (
            <View className="gap-2" key={t.id}>
              <Text variant="body-strong">
                转账 {i + 1} · {money(t.amount)} {t.received} {t.serial}
              </Text>
              {access.finance || access.customer ? <Screenshot id={t.id} /> : null}
              {access.finance && p.state === 'review' ? (
                <>
                  <Input
                    label="银行流水号"
                    value={transfers[i]!.serial}
                    onChangeText={(serial) => patch(i, { serial })}
                  />
                  <DateField
                    value={transfers[i]!.received}
                    onChange={(received) => patch(i, { received })}
                    maxDate={beijingToday()}
                    placeholder="实际到账日期"
                  />
                </>
              ) : null}
            </View>
          ))}
          {access.customer && p.state === 'submitted' ? action('撤回', 'withdraw') : null}
          {access.finance && p.state === 'submitted' ? action('开始审核', 'review') : null}
          {access.finance && p.state === 'review'
            ? action(
                '确认到账并下账',
                'confirm',
                p.changed || transfers.some((t) => !t.serial.trim() || !t.received),
              )
            : null}
          {access.finance && ['review', 'paid'].includes(p.state) ? (
            <>
              <Input
                label={p.state === 'paid' ? '撤销原因' : '退回原因'}
                value={reason}
                onChangeText={setReason}
              />
              {p.state === 'paid'
                ? action('撤销下账', 'reverse', !reason.trim())
                : action('退回', 'return', !reason.trim())}
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
