import React, { useState } from 'react';
import { Alert, Image, View } from 'react-native';
import { File } from 'expo-file-system';
import { Button, Input, Text } from '@/components/ui';
import { proofError, paymentBody } from './customer';
import type { Ticket } from './types';
import { money, tons, cents, proofUri } from './format';

export type Run = (title: string, input: Record<string, unknown>) => void;
export function PaymentForm({ rows, run, disabled }: { rows: Ticket[]; run: Run; disabled: boolean }) {
  const [picking, setPicking] = useState(false);
  const total = rows.reduce((n, t) => n + t.amount, 0);
  const [items, set] = useState([{ value: (total / 100).toFixed(2), proof: '' }]);
  function patch(index: number, change: Partial<(typeof items)[number]>) {
    set((prev) => prev.map((v, i) => (i === index ? { ...v, ...change } : v)));
  }
  async function pick(index: number) {
    setPicking(true);
    try {
      const file = await File.pickFileAsync({ mimeTypes: ['image/jpeg', 'image/png'] });
      if (file.canceled) return;
      if (file.result.size > 8 * 1024 * 1024) throw new Error('截图不能超过 8 MiB');
      const proof = await file.result.base64();
      const error = proofError(proof);
      if (error) throw new Error(error);
      patch(index, { proof });
    } catch (e) {
      Alert.alert('选择截图失败', String(e));
    } finally {
      setPicking(false);
    }
  }
  const transfers = items.map((v) => ({ amount: cents(v.value), proof: v.proof }));
  const left = total - transfers.reduce((n, v) => n + v.amount, 0);
  const complete = left === 0 && transfers.every((t) => t.proof && t.amount > 0);
  const body = complete ? paymentBody(rows, transfers) : null;
  return (
    <View className="gap-3">
      <View className="rounded-2xl bg-surface p-4 gap-2">
        <Text variant="caption" tone="secondary">
          结算金额
        </Text>
        <Text tabular variant="display">
          {money(total)}
        </Text>
        {rows.map((t) => (
          <View key={t.id} className="border-b border-border py-2">
            <Text variant="body-strong">
              {t.plate} · {t.number}
            </Text>
            <Text tabular>
              {tons(t.kg)} × {money(t.cents)}/吨 = {money(t.amount)}
            </Text>
          </View>
        ))}
      </View>
      {items.map((v, i) => (
        <View key={i} className="rounded-2xl bg-surface p-4 gap-2">
          <Input
            editable={!disabled && !picking}
            keyboardType="decimal-pad"
            label={'转账 ' + (i + 1) + ' 金额（元）'}
            value={v.value}
            onChangeText={(value) => patch(i, { value })}
          />
          {v.proof ? (
            <Image
              accessibilityLabel="转账截图"
              source={{ uri: proofUri(v.proof) }}
              className="w-full h-40"
              resizeMode="contain"
            />
          ) : null}
          <Button
            disabled={disabled || picking}
            variant="secondary"
            label={v.proof ? '更换截图' : '选择付款截图'}
            onPress={() => void pick(i)}
          />
          {items.length > 1 ? (
            <Button
              disabled={disabled || picking}
              variant="ghost"
              label="移除此笔"
              onPress={() => set(items.filter((_, j) => j !== i))}
            />
          ) : null}
        </View>
      ))}
      <Button
        disabled={disabled || picking}
        variant="outline"
        label="添加转账"
        onPress={() => set([...items, { value: left > 0 ? (left / 100).toFixed(2) : '', proof: '' }])}
      />
      {left !== 0 ? <Text tone="warning">转账差额 {money(left)}</Text> : null}
      {complete && !body ? <Text tone="danger">凭证请求超过 40 MiB，请更换较小的图片</Text> : null}
      <Button
        disabled={disabled || picking || !body}
        label="提交付款凭证"
        onPress={() =>
          body &&
          run('确认提交 ' + rows.length + ' 车 · ' + items.length + ' 笔 · ' + money(total) + '？', body)
        }
      />
    </View>
  );
}
