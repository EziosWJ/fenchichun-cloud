import React, { useState } from 'react';
import { Alert, Image, View } from 'react-native';
import { File } from 'expo-file-system';
import { Button, Input, Text } from '@/components/ui';
import type { Ticket } from './types';
import { money, tons, cents, proofUri } from './format';

export type Run = (title: string, input: Record<string, unknown>) => void;
export function PaymentForm({
  rows,
  run,
  disabled,
}: {
  rows: Ticket[];
  run: Run;
  disabled: boolean;
}) {
  const total = rows.reduce((n, t) => n + t.amount, 0);
  const [items, set] = useState([{ value: (total / 100).toFixed(2), proof: '' }]);
  function patch(index: number, change: Partial<(typeof items)[number]>) {
    set((prev) => prev.map((v, i) => (i === index ? { ...v, ...change } : v)));
  }
  async function pick(index: number) {
    try {
      const file = await File.pickFileAsync({ mimeTypes: ['image/jpeg', 'image/png'] });
      if (file.canceled) return;
      if (file.result.size > 8 * 1024 * 1024) throw new Error('截图不能超过 8 MB');
      patch(index, { proof: await file.result.base64() });
    } catch (e) {
      Alert.alert('选择截图失败', String(e));
    }
  }
  const transfers = items.map((v) => ({ amount: cents(v.value), proof: v.proof }));
  const left = total - transfers.reduce((n, v) => n + v.amount, 0);
  return (
    <View className="gap-3">
      <Text variant="title-sm">
        已选 {rows.length} 车 · {tons(rows.reduce((n, t) => n + t.kg, 0))} · {money(total)}
      </Text>
      {items.map((v, i) => (
        <View key={i} className="gap-2">
          <Input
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
            variant="secondary"
            label={v.proof ? '更换截图' : '选择付款截图'}
            onPress={() => void pick(i)}
          />
          {items.length > 1 ? (
            <Button
              variant="ghost"
              label="移除此笔"
              onPress={() => set(items.filter((_, j) => j !== i))}
            />
          ) : null}
        </View>
      ))}
      <Button
        variant="outline"
        label="添加转账"
        onPress={() =>
          set([...items, { value: left > 0 ? (left / 100).toFixed(2) : '', proof: '' }])
        }
      />
      {left !== 0 ? <Text tone="warning">转账差额 {money(left)}</Text> : null}
      <Button
        disabled={disabled || left !== 0 || transfers.some((v) => !v.proof || !v.amount)}
        label={'提交付款凭证 ' + money(total)}
        onPress={() =>
          run('确认提交 ' + money(total) + '？', {
            action: 'submit',
            tickets: rows.map((t) => t.id),
            prices: rows.map((t) => t.cents),
            transfers,
          })
        }
      />
    </View>
  );
}
