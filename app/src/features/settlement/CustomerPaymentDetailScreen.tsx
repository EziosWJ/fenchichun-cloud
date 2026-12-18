import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AlertTriangle, CheckCircle2 } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, StatusBadge } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { queryClient } from '@/lib/query';
import { generateIdempotencyKey, isConflictError, normalizeApiError } from '@/services/api';
import { useAuthStore } from '@/stores/auth';
import { beijingClockOf, beijingDateOf } from '@/features/weighbridge/time';
import { TicketPreviewModal } from '@/features/material-stats/TicketPreviewModal';
import { executeWithKey } from './api';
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
import { useLedger } from './useLedger';
import type { Ticket } from './types';

type Command = { body: Record<string, unknown>; key: string };

export default function CustomerPaymentDetailScreen() {
  const router = useRouter();
  const c = useThemeColors();
  const params = useLocalSearchParams<{ id?: string }>();
  const paymentId = Number(params.id ?? 0);
  const version = useAuthStore((s) => s.sessionVersion);
  const { isOffline } = useNetworkStatus();

  const q = useLedger();
  const data = q.data;
  const payment = data?.payments.find((p) => p.id === paymentId) ?? null;

  const [busy, setBusy] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [uncertain, setUncertain] = useState<Command>();
  const [previewTicket, setPreviewTicket] = useState<Ticket | null>(null);
  const pending = useRef(false);

  const disabled = isOffline || busy || q.isFetching || Boolean(q.error);

  const handleBack = () => {
    safeBack(router, '/(customer)/records');
  };

  async function sendWithdraw(cmd: Command) {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    const current = () => useAuthStore.getState().sessionVersion === version;
    try {
      await executeWithKey(cmd.body, cmd.key);
      if (!current()) return;
      setUncertain(undefined);
      toast.success('已撤回，可重新选单');
      router.navigate({
        pathname: '/(customer)/settle',
        params: { visit: String(Date.now()) },
      });
    } catch (e) {
      if (!current()) return;
      const err = normalizeApiError(e);
      if (isConflictError(err)) {
        setUncertain(undefined);
        toast.warning('状态已变化，请核对最新记录');
      } else if (['network', 'timeout', 'server'].includes(err.kind)) {
        setUncertain(cmd);
        toast.warning('撤回结果未确认，请先刷新核对');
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

  const proofIds = payment ? paymentProofIds(payment) : [];
  const totalAmount = payment ? paymentTotal(payment) : 0;
  const totalKg = payment ? paymentWeightKg(payment) : 0;
  const createdDate = payment ? beijingDateOf(payment.createdAt) : '';
  const createdClock = payment ? beijingClockOf(payment.createdAt) : '';
  const confirmedDate = payment?.confirmedAt ? beijingDateOf(payment.confirmedAt) : '';
  const confirmedClock = payment?.confirmedAt ? beijingClockOf(payment.confirmedAt) : '';
  const canWithdraw = Boolean(data?.access.customer && payment?.state === 'submitted');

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
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
      footer={
        canWithdraw ? (
          <Button
            variant="outline"
            size="lg"
            label="撤回凭证"
            loading={busy}
            disabled={disabled || Boolean(uncertain)}
            onPress={() => setConfirmWithdraw(true)}
          />
        ) : undefined
      }
    >
      <PageHeader
        title="付款凭证"
        onBack={handleBack}
      />

      {isOffline ? <OfflineBanner message="离线，暂不能撤回凭证" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? <LoadingState /> : null}

      {uncertain ? (
        <View className="gap-2 border-y border-warning-border bg-warning-subtle px-4 py-3.5">
          <Text variant="body-sm" tone="warning">
            上次撤回结果未确认，请刷新核对
          </Text>
          <View className="flex-row gap-2">
            <Button
              label="按原请求重试"
              size="sm"
              className="flex-1"
              disabled={disabled}
              onPress={() => void sendWithdraw(uncertain)}
            />
            <Button
              label="已完成核对"
              variant="ghost"
              size="sm"
              className="flex-1"
              disabled={busy}
              onPress={() => setUncertain(undefined)}
            />
          </View>
        </View>
      ) : null}

      {data && !q.isLoading && !payment ? (
        <EmptyState
          title="未找到该付款凭证"
          actionLabel="返回结算记录"
          onAction={() => router.replace('/(customer)/records')}
        />
      ) : null}

      {payment && stepState ? (
        <>
          <StepProgressBar
            steps={['提交凭证', '收款确认', '财务记账']}
            currentStep={stepState.currentStep}
            completed={stepState.completed}
            rejected={stepState.rejected}
          />

          <View className="gap-2 border-y border-border bg-surface px-4 py-4">
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="caption" tone="secondary">
                应付金额
              </Text>
              <StatusBadge
                label={paymentStatusLabel(payment)}
                tone={statusTone(payment.state)}
              />
            </View>
            <Text variant="display" tabular>
              {money(totalAmount)}
            </Text>
            <Text variant="caption" tone="secondary" tabular>
              {[
                createdDate ? `${createdDate}${createdClock ? ` ${createdClock}` : ''}` : '',
                `${payment.lines.length} 车`,
                tons(totalKg),
                `${proofIds.length} 张凭证`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>

          {payment.changed ? (
            <View className="flex-row items-center gap-2 border-y border-danger-border bg-danger-subtle px-4 py-3">
              <AlertTriangle size={16} color={c.dangerForeground} />
              <Text variant="body-sm" tone="danger" className="flex-1">
                磅单已变化，请撤回或等待退回后重新提交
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
                  payment.confirmedByName ? `确认人：${payment.confirmedByName}` : '',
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
                备注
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

      <ConfirmDialog
        visible={confirmWithdraw}
        title="确认撤回凭证？"
        description="撤回后需重新勾选磅单并上传付款凭证。"
        destructive
        loading={busy}
        onCancel={() => setConfirmWithdraw(false)}
        onConfirm={() => {
          setConfirmWithdraw(false);
          if (payment) {
            void sendWithdraw({
              body: { action: 'withdraw', paymentId: payment.id },
              key: generateIdempotencyKey(),
            });
          }
        }}
      />

      <TicketPreviewModal
        visible={Boolean(previewTicket)}
        siteCode={previewTicket?.site ?? ''}
        ticketNo={previewTicket?.number ?? ''}
        onClose={() => setPreviewTicket(null)}
      />
    </ScreenScaffold>
  );
}
