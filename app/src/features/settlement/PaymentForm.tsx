import React, { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { File } from 'expo-file-system';
import { CheckCircle2, ImagePlus, Trash2, ZoomIn } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, Separator, Text } from '@/components/ui';
import { toast } from '@/components/feedback';
import { paymentBody, proofError } from './customer';
import { cents, money, proofUri, tons } from './format';
import { ProofPreviewModal } from './ProofPreviewModal';
import type { Ticket } from './types';

export type Run = (title: string, input: Record<string, unknown>) => void;

export interface PaymentFormProps {
  rows: Ticket[];
  run: Run;
  disabled: boolean;
  submitting?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}

export function PaymentForm({
  rows,
  run,
  disabled,
  submitting = false,
  onDirtyChange,
}: PaymentFormProps) {
  const c = useThemeColors();
  const total = rows.reduce((n, t) => n + t.amount, 0);
  const totalKg = rows.reduce((n, t) => n + t.kg, 0);
  const initialValue = (total / 100).toFixed(2);
  const [picking, setPicking] = useState(false);
  const [rowsExpanded, setRowsExpanded] = useState(false);
  const [items, setItems] = useState([{ value: initialValue, proof: '' }]);
  const [preview, setPreview] = useState<{ uri: string; title: string; subtitle: string } | null>(
    null,
  );

  const dirty =
    items.length > 1 ||
    items[0]?.value !== initialValue ||
    items.some((item) => Boolean(item.proof));

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  function patch(index: number, change: Partial<(typeof items)[number]>) {
    setItems((prev) => prev.map((v, i) => (i === index ? { ...v, ...change } : v)));
  }

  async function pick(index: number) {
    setPicking(true);
    try {
      const file = await File.pickFileAsync({ mimeTypes: ['image/jpeg', 'image/png'] });
      if (file.canceled) return;
      if (file.result.size > 8 * 1024 * 1024) throw new Error('单张截图不能超过 8 MiB');
      const proof = await file.result.base64();
      const error = proofError(proof);
      if (error) throw new Error(error);
      patch(index, { proof });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      toast.error('选择截图失败', message);
    } finally {
      setPicking(false);
    }
  }

  const transfers = items.map((v) => ({ amount: cents(v.value), proof: v.proof }));
  const left = total - transfers.reduce((n, v) => n + v.amount, 0);
  const hasAllProofs = transfers.every((t) => Boolean(t.proof) && t.amount > 0);
  const complete = left === 0 && hasAllProofs;
  const body = complete ? paymentBody(rows, transfers) : null;
  const formLocked = disabled || picking || submitting;

  return (
    <View className="gap-3">
      <View className="gap-2 rounded-2xl border border-border bg-surface p-4">
        <View className="flex-row items-baseline justify-between gap-2">
          <View className="gap-0.5">
            <Text variant="caption" tone="secondary">
              结算金额
            </Text>
            <Text tabular variant="display">
              {money(total)}
            </Text>
          </View>
          <Text variant="body-sm" tone="secondary" tabular>
            {rows.length} 车 · {tons(totalKg)}
          </Text>
        </View>

        {rows.length > 2 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setRowsExpanded((prev) => !prev)}
            className="pt-1"
          >
            <Text variant="body-sm" tone="brand">
              {rowsExpanded ? '收起已选磅单' : `查看已选 ${rows.length} 车明细`}
            </Text>
          </Pressable>
        ) : null}

        {rows.length <= 2 || rowsExpanded ? (
          <View className="pt-1">
            <Separator className="mb-2" />
            {rows.map((t, index) => (
              <View key={t.id} className="gap-0.5 py-1.5">
                {index > 0 ? <Separator className="mb-1.5" /> : null}
                <View className="flex-row items-center justify-between gap-2">
                  <Text variant="body-strong">
                    {t.plate} · {t.number}
                  </Text>
                  <Text variant="body-sm" tabular>
                    {money(t.amount)}
                  </Text>
                </View>
                <Text variant="caption" tone="secondary" tabular>
                  {t.day} · {tons(t.kg)} × {money(t.cents)}/吨
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {items.map((v, i) => {
        const uri = v.proof ? proofUri(v.proof) : '';
        const transferAmount = cents(v.value);
        return (
          <View key={i} className="gap-3 rounded-2xl border border-border bg-surface p-4">
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="body-strong">转账 {i + 1}</Text>
              {items.length > 1 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`移除转账 ${i + 1}`}
                  disabled={formLocked}
                  onPress={() => setItems(items.filter((_, j) => j !== i))}
                  className="min-h-[36px] flex-row items-center gap-1 px-2 active:opacity-60"
                >
                  <Trash2 size={15} color={c.dangerForeground} />
                  <Text variant="body-sm" tone="danger">
                    移除
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <Input
              editable={!formLocked}
              keyboardType="decimal-pad"
              label="转账金额（元）"
              placeholder="0.00"
              value={v.value}
              onChangeText={(value) => patch(i, { value })}
            />

            {items.length > 1 && left > 0 ? (
              <Pressable
                accessibilityRole="button"
                disabled={formLocked}
                onPress={() =>
                  patch(i, { value: ((transferAmount + left) / 100).toFixed(2) })
                }
                className="min-h-[36px] self-start rounded-full border border-border bg-surface-secondary px-3 justify-center active:opacity-75"
              >
                <Text variant="caption" tone="brand" tabular>
                  填入差额 +{money(left)}
                </Text>
              </Pressable>
            ) : null}

            {uri ? (
              <View className="gap-2">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`放大查看转账 ${i + 1} 截图`}
                  onPress={() =>
                    setPreview({
                      uri,
                      title: `转账 ${i + 1}`,
                      subtitle: transferAmount > 0 ? money(transferAmount) : '',
                    })
                  }
                  className="overflow-hidden rounded-xl border border-border bg-surface-secondary active:opacity-85"
                >
                  <Image
                    accessibilityLabel="转账截图"
                    source={{ uri }}
                    className="h-40 w-full"
                    resizeMode="contain"
                  />
                  <View className="flex-row items-center justify-center gap-1.5 border-t border-border bg-surface py-2">
                    <ZoomIn size={15} color={c.brandText} />
                    <Text variant="caption" tone="brand" className="font-medium">
                      查看大图
                    </Text>
                  </View>
                </Pressable>
                <Button
                  disabled={formLocked}
                  variant="secondary"
                  size="sm"
                  label="更换截图"
                  onPress={() => void pick(i)}
                />
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`选择转账 ${i + 1} 付款截图`}
                disabled={formLocked}
                onPress={() => void pick(i)}
                className="items-center justify-center gap-1.5 rounded-xl border border-dashed border-border-strong bg-surface-secondary py-5 active:opacity-75"
              >
                <ImagePlus size={22} color={c.brandText} />
                <Text variant="body-sm" tone="brand" className="font-medium">
                  选择付款截图
                </Text>
                <Text variant="caption" tone="secondary">
                  PNG / JPEG，单张不超过 8 MiB
                </Text>
              </Pressable>
            )}
          </View>
        );
      })}

      <Button
        disabled={formLocked}
        variant="outline"
        label="添加转账"
        onPress={() =>
          setItems([...items, { value: left > 0 ? (left / 100).toFixed(2) : '', proof: '' }])
        }
      />

      {complete && !body ? (
        <View className="rounded-xl border border-danger-border bg-danger-subtle px-3.5 py-2.5">
          <Text variant="body-sm" tone="danger">
            凭证请求超过 40 MiB，请更换较小的图片
          </Text>
        </View>
      ) : left > 0 ? (
        <View className="rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
          <Text variant="body-sm" tone="warning" tabular>
            还差 {money(left)}
          </Text>
        </View>
      ) : left < 0 ? (
        <View className="rounded-xl border border-danger-border bg-danger-subtle px-3.5 py-2.5">
          <Text variant="body-sm" tone="danger" tabular>
            超出 {money(-left)}
          </Text>
        </View>
      ) : !hasAllProofs ? (
        <View className="rounded-xl border border-border bg-surface-secondary px-3.5 py-2.5">
          <Text variant="body-sm" tone="secondary">
            金额已对齐，请上传付款截图
          </Text>
        </View>
      ) : (
        <View className="flex-row items-center gap-2 rounded-xl border border-success-border bg-success-subtle px-3.5 py-2.5">
          <CheckCircle2 size={16} color={c.successForeground} />
          <Text variant="body-sm" tone="success">
            金额与截图已就绪
          </Text>
        </View>
      )}

      <Button
        loading={submitting}
        disabled={formLocked || !body}
        label="提交付款凭证"
        onPress={() =>
          body &&
          run(
            `确认提交 ${rows.length} 车 · ${items.length} 笔 · ${money(total)}？`,
            body,
          )
        }
      />

      <ProofPreviewModal
        visible={Boolean(preview)}
        uri={preview?.uri}
        title={preview?.title}
        subtitle={preview?.subtitle}
        onClose={() => setPreview(null)}
      />
    </View>
  );
}
