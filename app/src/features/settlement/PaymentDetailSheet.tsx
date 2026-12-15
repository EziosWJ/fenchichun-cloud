import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ZoomIn } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { useAuthStore } from '@/stores/auth';
import { Button, Input, Separator, Text } from '@/components/ui';
import { BottomSheetModal, DateField, SectionHeader, StatusBadge } from '@/components/shared';
import { ConfirmDialog } from '@/components/feedback';
import { beijingDateOf, beijingToday } from '@/features/weighbridge/time';
import { proof } from './api';
import { money, paymentTotal, paymentWeightKg, proofUri, status, statusTone, tons } from './format';
import { ProofPreviewModal } from './ProofPreviewModal';
import type { Access, Payment } from './types';

interface TransferDraft {
  id: number;
  serial: string;
  received: string;
}

interface PreviewState {
  uri: string;
  title: string;
  subtitle: string;
}

interface ConfirmActionState {
  title: string;
  description: string;
  destructive?: boolean;
  body: Record<string, unknown>;
}

function TransferProof({
  transferId,
  autoLoad,
  title,
  subtitle,
  onPreview,
}: {
  transferId: number;
  autoLoad: boolean;
  title: string;
  subtitle: string;
  onPreview: (next: PreviewState) => void;
}) {
  const c = useThemeColors();
  const version = useAuthStore((s) => s.sessionVersion);
  const [requested, setRequested] = useState(false);
  const enabled = autoLoad || requested;

  const q = useQuery({
    queryKey: ['settlement-proof', version, transferId],
    queryFn: () => proof(transferId),
    enabled,
    gcTime: 5 * 60 * 1000,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  if (!enabled) {
    return (
      <Button
        variant="outline"
        size="sm"
        label="查看付款截图"
        onPress={() => setRequested(true)}
      />
    );
  }

  if (q.isFetching && !q.data) {
    return (
      <View className="h-36 items-center justify-center gap-2 rounded-xl border border-border bg-surface-secondary">
        <ActivityIndicator color={c.brand} />
        <Text variant="caption" tone="secondary">
          加载截图中…
        </Text>
      </View>
    );
  }

  if (q.error) {
    return (
      <View className="gap-2 rounded-xl border border-danger-border bg-danger-subtle p-3">
        <Text variant="body-sm" tone="danger">
          {q.error.message}
        </Text>
        <Button
          size="sm"
          variant="secondary"
          label="重新加载"
          onPress={() => void q.refetch()}
        />
      </View>
    );
  }

  if (!q.data) return null;

  const uri = proofUri(q.data.proof);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="放大查看付款截图"
      onPress={() => onPreview({ uri, title, subtitle })}
      className="overflow-hidden rounded-xl border border-border bg-surface-secondary active:opacity-85"
    >
      <Image
        accessibilityLabel="付款截图"
        source={{ uri }}
        className="h-44 w-full"
        resizeMode="contain"
      />
      <View className="flex-row items-center justify-center gap-1.5 border-t border-border bg-surface py-2">
        <ZoomIn size={15} color={c.brandText} />
        <Text variant="caption" tone="brand" className="font-medium">
          放大查看
        </Text>
      </View>
    </Pressable>
  );
}

export interface PaymentDetailSheetProps {
  visible: boolean;
  payment: Payment | null;
  access: Access;
  disabled: boolean;
  submitting?: boolean;
  onClose: () => void;
  onExecute: (body: Record<string, unknown>) => void;
}

export function PaymentDetailSheet({
  visible,
  payment,
  access,
  disabled,
  submitting = false,
  onClose,
  onExecute,
}: PaymentDetailSheetProps) {
  if (!visible || !payment) return null;
  return (
    <PaymentDetailSheetContent
      key={payment.id}
      payment={payment}
      access={access}
      disabled={disabled}
      submitting={submitting}
      onClose={onClose}
      onExecute={onExecute}
    />
  );
}

function PaymentDetailSheetContent({
  payment,
  access,
  disabled,
  submitting = false,
  onClose,
  onExecute,
}: Omit<PaymentDetailSheetProps, 'visible' | 'payment'> & { payment: Payment }) {
  const c = useThemeColors();
  const { height } = useWindowDimensions();
  const [drafts, setDrafts] = useState<TransferDraft[]>(() =>
    payment.transfers.map((t) => ({
      id: t.id,
      serial: t.serial || '',
      received: t.received || '',
    })),
  );
  const [linesExpanded, setLinesExpanded] = useState(false);
  const [reasonMode, setReasonMode] = useState<'return' | 'reverse' | null>(null);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState | null>(null);

  const activeReasonMode =
    (reasonMode === 'return' && payment.state === 'review') ||
    (reasonMode === 'reverse' && payment.state === 'paid')
      ? reasonMode
      : null;

  const totalAmount = paymentTotal(payment);
  const totalKg = paymentWeightKg(payment);
  const createdDate = beijingDateOf(payment.createdAt);
  const today = beijingToday();
  const isFinanceReview = access.finance && payment.state === 'review';
  const showProof = access.finance || access.customer;
  const visibleLines = linesExpanded ? payment.lines : payment.lines.slice(0, 3);
  const firstReceived = drafts[0]?.received ?? '';
  const missingReviewFields =
    drafts.length !== payment.transfers.length ||
    drafts.some((d) => !d.serial.trim() || !d.received);

  const patchDraft = (index: number, patch: Partial<TransferDraft>) => {
    setDrafts((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const renderFooter = () => {
    if (activeReasonMode) {
      const isReverse = activeReasonMode === 'reverse';
      return (
        <View className="flex-row gap-2 pb-1">
          <Button
            variant="secondary"
            label="取消"
            className="flex-1"
            disabled={submitting}
            onPress={() => {
              setReasonMode(null);
              setReason('');
            }}
          />
          <Button
            variant="destructive"
            label={isReverse ? '确认撤销下账' : '确认退回'}
            className="flex-1"
            loading={submitting}
            disabled={disabled || submitting || !reason.trim()}
            onPress={() =>
              onExecute({
                action: activeReasonMode,
                paymentId: payment.id,
                reason: reason.trim(),
              })
            }
          />
        </View>
      );
    }

    if (access.customer && payment.state === 'submitted') {
      return (
        <Button
          variant="outline"
          label="撤回凭证"
          loading={submitting}
          disabled={disabled || submitting}
          onPress={() =>
            setConfirmAction({
              title: '确认撤回凭证？',
              description: '撤回后需重新勾选磅单并上传转账截图。',
              body: { action: 'withdraw', paymentId: payment.id },
            })
          }
        />
      );
    }

    if (access.finance && payment.state === 'submitted') {
      return (
        <Button
          label="开始审核"
          loading={submitting}
          disabled={disabled || submitting}
          onPress={() => onExecute({ action: 'review', paymentId: payment.id })}
        />
      );
    }

    if (isFinanceReview) {
      const blockedText = payment.changed
        ? '磅单已变化，请核对后退回'
        : missingReviewFields
          ? '请补齐流水号与到账日期'
          : '';
      return (
        <View className="gap-2 pb-1">
          {blockedText ? (
            <Text variant="caption" tone={payment.changed ? 'danger' : 'secondary'}>
              {blockedText}
            </Text>
          ) : null}
          <View className="flex-row gap-2">
            <Button
              variant="outline"
              label="退回"
              className="flex-1"
              disabled={disabled || submitting}
              onPress={() => {
                setReason('');
                setReasonMode('return');
              }}
            />
            <Button
              label="确认到账并下账"
              className="flex-1"
              loading={submitting}
              disabled={disabled || submitting || payment.changed || missingReviewFields}
              onPress={() =>
                setConfirmAction({
                  title: '确认到账并下账？',
                  description: `${payment.name} · ${payment.lines.length} 车 · ${money(totalAmount)}`,
                  body: {
                    action: 'confirm',
                    paymentId: payment.id,
                    transfers: drafts,
                  },
                })
              }
            />
          </View>
        </View>
      );
    }

    if (access.finance && payment.state === 'paid') {
      return (
        <Button
          variant="outline"
          label="撤销下账"
          disabled={disabled || submitting}
          onPress={() => {
            setReason('');
            setReasonMode('reverse');
          }}
        />
      );
    }

    return undefined;
  };

  return (
    <>
      <BottomSheetModal
        visible={!preview && !confirmAction}
        title={access.customer ? `付款凭证 #${payment.id}` : `${payment.name} · #${payment.id}`}
        subtitle={`${createdDate ? `${createdDate} · ` : ''}${payment.lines.length} 车 · ${tons(totalKg)}`}
        scrollable={false}
        onClose={() => {
          if (!submitting) onClose();
        }}
        footer={renderFooter()}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView
            style={{ maxHeight: Math.round(height * 0.58) }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View className="gap-4 pb-2">
              <View className="flex-row items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5">
                <View className="gap-1">
                  <Text variant="caption" tone="secondary">
                    凭证总额
                  </Text>
                  <Text variant="title-sm" tabular>
                    {money(totalAmount)}
                  </Text>
                </View>
                <StatusBadge
                  label={status[payment.state] ?? payment.state}
                  tone={statusTone(payment.state)}
                />
              </View>

              {access.finance && payment.account ? (
                <Text variant="body-sm" tone="secondary">
                  收款账户标识：{payment.account}
                </Text>
              ) : null}

              {payment.changed ? (
                <View className="flex-row items-center gap-2 rounded-xl border border-danger-border bg-danger-subtle px-3 py-2.5">
                  <AlertTriangle size={16} color={c.dangerForeground} />
                  <Text variant="body-sm" tone="danger" className="flex-1">
                    磅单已变化，请核对后处理
                  </Text>
                </View>
              ) : null}

              {payment.reason ? (
                <View className="rounded-xl border border-warning-border bg-warning-subtle px-3 py-2.5">
                  <Text variant="caption" tone="warning">
                    退回 / 撤销原因
                  </Text>
                  <Text variant="body-sm" tone="warning" className="mt-0.5">
                    {payment.reason}
                  </Text>
                </View>
              ) : null}

              {activeReasonMode ? (
                <View className="gap-2 rounded-xl border border-border bg-surface p-3.5">
                  <Input
                    label={activeReasonMode === 'reverse' ? '撤销原因' : '退回原因'}
                    placeholder={
                      activeReasonMode === 'reverse' ? '请输入撤销下账原因' : '请输入退回原因'
                    }
                    value={reason}
                    onChangeText={setReason}
                    editable={!submitting}
                    multiline
                  />
                </View>
              ) : null}

              <View className="gap-2">
                <SectionHeader title={`转账明细 · ${payment.transfers.length} 笔`} className="mb-0" />
                {payment.transfers.map((t, index) => {
                  const draft = drafts[index];
                  const title = `转账 ${index + 1}`;
                  const subtitle = `${money(t.amount)}${t.received ? ` · ${t.received}` : ''}`;
                  return (
                    <View key={t.id} className="gap-2.5">
                      {index > 0 ? <Separator /> : null}
                      <View className="flex-row items-center justify-between gap-2">
                        <Text variant="body-strong">{title}</Text>
                        <Text variant="body-strong" tabular>
                          {money(t.amount)}
                        </Text>
                      </View>

                      {t.received || t.serial ? (
                        <Text variant="caption" tone="secondary" tabular>
                          {t.received ? `到账 ${t.received}` : ''}
                          {t.received && t.serial ? ' · ' : ''}
                          {t.serial ? `流水 ${t.serial}` : ''}
                        </Text>
                      ) : null}

                      {showProof ? (
                        <TransferProof
                          transferId={t.id}
                          autoLoad={isFinanceReview}
                          title={title}
                          subtitle={subtitle}
                          onPreview={(next) => setPreview(next)}
                        />
                      ) : null}

                      {isFinanceReview ? (
                        <View className="gap-2.5 pt-1">
                          <Input
                            label="银行流水号"
                            placeholder="请输入银行流水号"
                            value={draft?.serial ?? ''}
                            editable={!disabled && !submitting}
                            onChangeText={(serial) => patchDraft(index, { serial })}
                          />
                          <DateField
                            title="实际到账日期"
                            placeholder="实际到账日期"
                            maxDate={today}
                            disabled={disabled || submitting}
                            value={draft?.received ?? ''}
                            onChange={(received) => patchDraft(index, { received })}
                          />
                          <View className="flex-row flex-wrap gap-2">
                            <Pressable
                              accessibilityRole="button"
                              disabled={disabled || submitting}
                              onPress={() => patchDraft(index, { received: today })}
                              className="min-h-[34px] items-center justify-center rounded-full border border-border bg-surface px-3 active:bg-surface-secondary"
                            >
                              <Text variant="caption" tone="brand">
                                今天
                              </Text>
                            </Pressable>
                            {index > 0 && firstReceived ? (
                              <Pressable
                                accessibilityRole="button"
                                disabled={disabled || submitting}
                                onPress={() => patchDraft(index, { received: firstReceived })}
                                className="min-h-[34px] items-center justify-center rounded-full border border-border bg-surface px-3 active:bg-surface-secondary"
                              >
                                <Text variant="caption" tone="brand">
                                  同第 1 笔
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              <Separator />

              <View className="gap-2">
                <SectionHeader
                  title={`关联磅单 · ${payment.lines.length} 车`}
                  className="mb-0"
                  action={
                    payment.lines.length > 3 ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setLinesExpanded((prev) => !prev)}
                        className="py-1"
                      >
                        <Text variant="body-sm" tone="brand">
                          {linesExpanded ? '收起' : `展开全部 ${payment.lines.length} 车`}
                        </Text>
                      </Pressable>
                    ) : undefined
                  }
                />
                {visibleLines.map((line, index) => (
                  <View key={line.id} className="gap-1">
                    {index > 0 ? <Separator className="my-1" /> : null}
                    <View className="flex-row items-center justify-between gap-2">
                      <Text variant="body-strong" tabular>
                        {line.plate}
                      </Text>
                      <Text variant="body-sm" tabular>
                        {money(line.amount)}
                      </Text>
                    </View>
                    <Text variant="caption" tone="secondary" tabular>
                      {line.day} · {line.site} / {line.number} · {tons(line.kg)} ×{' '}
                      {money(line.cents)}/吨
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </BottomSheetModal>

      <ProofPreviewModal
        visible={Boolean(preview)}
        uri={preview?.uri}
        title={preview?.title}
        subtitle={preview?.subtitle}
        onClose={() => setPreview(null)}
      />

      <ConfirmDialog
        visible={Boolean(confirmAction)}
        title={confirmAction?.title ?? ''}
        description={confirmAction?.description ?? ''}
        destructive={confirmAction?.destructive}
        loading={submitting}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          const action = confirmAction;
          setConfirmAction(null);
          if (action) onExecute(action.body);
        }}
      />
    </>
  );
}
