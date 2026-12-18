import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AlertTriangle, CheckCircle2 } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, Text } from '@/components/ui';
import { BottomSheetModal, PageHeader, ScreenScaffold, StatusBadge } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
} from '@/components/feedback';
import { beijingClockOf, beijingDateOf } from '@/features/weighbridge/time';
import { TicketPreviewModal } from '@/features/material-stats/TicketPreviewModal';
import { MAX_REMARK_LENGTH } from './customer';
import {
  money,
  paymentProofIds,
  paymentStatusLabel,
  paymentTotal,
  paymentWeightKg,
  statusTone,
  tons,
} from './format';
import { RemoteProofGallery } from './ProofGallery';
import { SettlementBreakdown } from './SettlementBreakdown';
import { StepProgressBar } from './StepProgressBar';
import { useEmployeeSettlement } from './useEmployeeSettlement';
import type { Ticket } from './types';

export default function BossConfirmDetailScreen() {
  const router = useRouter();
  const c = useThemeColors();
  const params = useLocalSearchParams<{ id?: string }>();
  const paymentId = Number(params.id ?? 0);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [previewTicket, setPreviewTicket] = useState<Ticket | null>(null);

  const { q, data, mutation, runCommand, disabled, isOffline } = useEmployeeSettlement(
    { party: '', from: '', to: '' },
    (action) => {
      if (action === 'confirm') {
        setConfirmOpen(false);
      } else if (action === 'return') {
        setReturnOpen(false);
        setReason('');
      }
    },
  );

  const payment = data?.payments.find((p) => p.id === paymentId) ?? null;

  const handleBack = () => {
    safeBack(router, '/finance/grain-settlement-confirm');
  };

  const proofIds = payment ? paymentProofIds(payment) : [];
  const totalAmount = payment ? paymentTotal(payment) : 0;
  const totalKg = payment ? paymentWeightKg(payment) : 0;
  const createdDate = payment ? beijingDateOf(payment.createdAt) : '';
  const createdClock = payment ? beijingClockOf(payment.createdAt) : '';
  const confirmedDate = payment?.confirmedAt ? beijingDateOf(payment.confirmedAt) : '';
  const confirmedClock = payment?.confirmedAt ? beijingClockOf(payment.confirmedAt) : '';

  const canAct = Boolean(data?.access.confirm && payment?.state === 'submitted');
  const trimmedReason = reason.trim();
  const reasonLength = Array.from(trimmedReason).length;
  const reasonTooLong = reasonLength > MAX_REMARK_LENGTH;

  const stepState = payment
    ? payment.state === 'paid'
      ? { currentStep: 2, completed: true, rejected: false }
      : payment.state === 'confirmed'
        ? { currentStep: 2, completed: false, rejected: false }
        : payment.state === 'returned' || payment.state === 'withdrawn'
          ? { currentStep: 1, completed: false, rejected: true }
          : { currentStep: 1, completed: false, rejected: false }
    : null;

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
      footer={
        canAct && payment ? (
          <View className="gap-2">
            {payment.changed ? (
              <Text variant="caption" tone="danger">
                磅单已变化，请核对后退回
              </Text>
            ) : null}
            <View className="flex-row gap-3">
              <Button
                variant="outline"
                size="lg"
                label="退回"
                className="flex-1"
                disabled={disabled}
                onPress={() => {
                  setReason('');
                  setReturnOpen(true);
                }}
              />
              <Button
                size="lg"
                label="确认收款"
                className="flex-1"
                loading={mutation.isPending}
                disabled={disabled || payment.changed}
                onPress={() => setConfirmOpen(true)}
              />
            </View>
          </View>
        ) : undefined
      }
    >
      <PageHeader title="收款确认" onBack={handleBack} />

      {isOffline ? <OfflineBanner message="当前离线，联网后才能确认收款或退回" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <LoadingState /> : null}

      {data && !data.access.confirm ? (
        <EmptyState title="仅具备收款确认权限的人员可操作" />
      ) : data && !q.isPending && !payment ? (
        <EmptyState
          title="未找到该付款凭证"
          actionLabel="返回收款确认列表"
          onAction={() => router.replace('/finance/grain-settlement-confirm')}
        />
      ) : null}

      {data?.access.confirm && payment && stepState ? (
        <>
          <StepProgressBar
            steps={['客户提交', '收款确认', '财务记账']}
            currentStep={stepState.currentStep}
            completed={stepState.completed}
            rejected={stepState.rejected}
          />

          <View className="gap-2 border-y border-border bg-surface px-4 py-4">
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="title-sm" className="flex-1" numberOfLines={1}>
                {payment.name}
              </Text>
              <StatusBadge
                label={paymentStatusLabel(payment)}
                tone={statusTone(payment.state)}
              />
            </View>
            <View className="flex-row flex-wrap items-end justify-between gap-x-3 gap-y-1">
              <Text variant="display" tabular>
                {money(totalAmount)}
              </Text>
              <Text variant="title" tabular>
                {tons(totalKg)}
              </Text>
            </View>
            <Text variant="caption" tone="secondary" tabular>
              {[
                `${payment.lines.length} 车`,
                createdDate ? `提交时间 ${createdDate}${createdClock ? ` ${createdClock}` : ''}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>

          {payment.changed ? (
            <View className="flex-row items-center gap-2 border-y border-danger-border bg-danger-subtle px-4 py-3">
              <AlertTriangle size={16} color={c.dangerForeground} />
              <Text variant="body-sm" tone="danger" className="flex-1">
                磅单已变化，请核对后退回
              </Text>
            </View>
          ) : null}

          {(payment.state === 'confirmed' || payment.state === 'paid') &&
          (confirmedDate || payment.confirmedByName) ? (
            <View className="flex-row items-center gap-2 border-y border-success-border bg-success-subtle px-4 py-3">
              <CheckCircle2 size={16} color={c.successForeground} />
              <Text variant="body-sm" tone="success" tabular className="flex-1">
                {[
                  '收款已确认',
                  payment.confirmedByName ? `确认人 ${payment.confirmedByName}` : '',
                  confirmedDate ? `${confirmedDate}${confirmedClock ? ` ${confirmedClock}` : ''}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
          ) : null}

          {payment.reason ? (
            <View className="gap-1 border-y border-warning-border bg-warning-subtle px-4 py-3">
              <Text variant="caption" tone="warning">
                退回原因
              </Text>
              <Text variant="body-sm" tone="warning">
                {payment.reason}
              </Text>
            </View>
          ) : null}

          {payment.remark?.trim() ? (
            <View className="gap-1 border-y border-border bg-surface px-4 py-3.5">
              <Text variant="caption" tone="secondary">
                客户备注
              </Text>
              <Text variant="body-sm">{payment.remark.trim()}</Text>
            </View>
          ) : null}

          <View className="border-y border-border bg-surface px-4 py-4">
            <RemoteProofGallery proofIds={proofIds} title="付款凭证" />
          </View>

          <View className="border-y border-border bg-surface px-4 py-3.5">
            <SettlementBreakdown
              rows={payment.lines}
              title={`关联磅单 · ${payment.lines.length} 车`}
              flat
              collapsible={false}
              onPressTicket={setPreviewTicket}
            />
          </View>
        </>
      ) : null}

      {payment ? (
        <>
          <ConfirmDialog
            visible={confirmOpen}
            title="确认收款？"
            description={`${payment.name} · ${payment.lines.length} 车 · ${money(totalAmount)}\n确认收款后将锁定，不可撤销。`}
            confirmLabel="确认收款"
            loading={mutation.isPending}
            onCancel={() => setConfirmOpen(false)}
            onConfirm={() => {
              void runCommand({ action: 'confirm', paymentId: payment.id });
            }}
          />

          <BottomSheetModal
            visible={returnOpen}
            title="退回付款凭证"
            onClose={() => {
              if (!mutation.isPending) {
                setReturnOpen(false);
                setReason('');
              }
            }}
            footer={
              <View className="flex-row gap-3 pb-1">
                <Button
                  variant="secondary"
                  size="lg"
                  label="取消"
                  className="flex-1"
                  disabled={mutation.isPending}
                  onPress={() => {
                    setReturnOpen(false);
                    setReason('');
                  }}
                />
                <Button
                  variant="destructive"
                  size="lg"
                  label="确认退回"
                  className="flex-1"
                  loading={mutation.isPending}
                  disabled={disabled || !trimmedReason || reasonTooLong}
                  onPress={() => {
                    void runCommand({
                      action: 'return',
                      paymentId: payment.id,
                      reason: trimmedReason,
                    });
                  }}
                />
              </View>
            }
          >
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
              <Input
                label="退回原因"
                placeholder="请输入退回原因"
                maxLength={MAX_REMARK_LENGTH}
                multiline
                value={reason}
                onChangeText={setReason}
                editable={!mutation.isPending}
                error={reasonTooLong ? `退回原因不能超过 ${MAX_REMARK_LENGTH} 字` : undefined}
                helperText={!reasonTooLong ? `${reasonLength} / ${MAX_REMARK_LENGTH}` : undefined}
              />
            </KeyboardAvoidingView>
          </BottomSheetModal>
        </>
      ) : null}

      <TicketPreviewModal
        visible={Boolean(previewTicket)}
        siteCode={previewTicket?.site ?? ''}
        ticketNo={previewTicket?.number ?? ''}
        onClose={() => setPreviewTicket(null)}
      />
    </ScreenScaffold>
  );
}
