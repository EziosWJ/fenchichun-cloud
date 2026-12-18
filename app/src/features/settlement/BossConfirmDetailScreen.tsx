import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AlertTriangle, CheckCircle2, FileText, ReceiptText } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DetailHero,
  FloatingActionDock,
  KeyValueGroup,
  PageHeader,
  ScreenScaffold,
  SectionCard,
  StatusBadge,
  StepDots,
  type KeyValueItem,
  type StepDotItem,
} from '@/components/shared';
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
  const createdText = createdDate ? `${createdDate}${createdClock ? ` ${createdClock}` : ''}` : '';
  const confirmedText = confirmedDate
    ? `${confirmedDate}${confirmedClock ? ` ${confirmedClock}` : ''}`
    : '';

  const canAct = Boolean(data?.access.confirm && payment?.state === 'submitted');
  const trimmedReason = reason.trim();
  const reasonLength = Array.from(trimmedReason).length;
  const reasonTooLong = reasonLength > MAX_REMARK_LENGTH;

  const stepDots: StepDotItem[] = !payment
    ? []
    : payment.state === 'paid'
      ? [
          { label: '客户提交', state: 'done' },
          { label: '收款确认', state: 'done' },
          { label: '财务记账', state: 'done' },
        ]
      : payment.state === 'confirmed'
        ? [
            { label: '客户提交', state: 'done' },
            { label: '收款确认', state: 'done' },
            { label: '财务记账', state: 'pending' },
          ]
        : payment.state === 'returned' || payment.state === 'withdrawn'
          ? [
              { label: '客户提交', state: 'done' },
              { label: payment.state === 'returned' ? '已退回' : '已撤回', state: 'danger' },
              { label: '财务记账', state: 'pending' },
            ]
          : [
              { label: '客户提交', state: 'done' },
              { label: '收款确认', state: 'pending' },
              { label: '财务记账', state: 'pending' },
            ];

  const infoItems: KeyValueItem[] = !payment
    ? []
    : [
        { label: '客户名称', value: payment.name },
        { label: '提交时间', value: createdText || '—', tabular: true },
        { label: '客户备注', value: payment.remark?.trim() || undefined, hideIfEmpty: true },
        { label: '确认人', value: payment.confirmedByName || undefined, hideIfEmpty: true },
        { label: '确认时间', value: confirmedText || undefined, tabular: true, hideIfEmpty: true },
        {
          label: '退回原因',
          value: payment.reason || undefined,
          tone: 'danger',
          hideIfEmpty: true,
        },
      ];

  const showHero = Boolean(data?.access.confirm && payment && !q.isPending && !q.error);

  return (
    <ScreenScaffold
      branded={showHero}
      scroll
      footerStyle="dock"
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      header={
        <PageHeader
          variant="sticky"
          tone={showHero ? 'navy' : 'default'}
          bordered={showHero}
          title="收款确认"
          onBack={handleBack}
        />
      }
      footer={
        canAct && payment ? (
          <FloatingActionDock
            hint={payment.changed ? '磅单已变化，请核对后退回' : undefined}
            secondary={{
              label: '退回',
              destructive: true,
              disabled,
              onPress: () => {
                setReason('');
                setReturnOpen(true);
              },
            }}
            primary={{
              label: '确认收款',
              icon: 'check',
              loading: mutation.isPending,
              disabled: disabled || payment.changed,
              onPress: () => setConfirmOpen(true),
            }}
          />
        ) : undefined
      }
      banner={isOffline ? <OfflineBanner message="当前离线，联网后才能确认收款或退回" /> : null}
    >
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

      {showHero && payment ? (
        <>
          <DetailHero
            eyebrow={createdText ? `提交于 ${createdText}` : undefined}
            title={payment.name}
            primaryLabel="收款金额"
            primaryValue={money(totalAmount)}
            statusSlot={
              <>
                <StatusBadge
                  variant="frosted"
                  label={paymentStatusLabel(payment)}
                  tone={statusTone(payment.state)}
                />
                {payment.changed ? (
                  <StatusBadge variant="frosted" label="磅单已变化" tone="danger" />
                ) : null}
              </>
            }
            alertText={payment.changed ? '磅单已变化，请核对后退回' : undefined}
            metrics={[
              { label: '总重量', value: tons(totalKg) },
              { label: '关联车次', value: `${payment.lines.length} 车` },
              { label: '付款凭证', value: `${proofIds.length} 张` },
            ]}
          />

          <View className="-mt-4 gap-3">
            <SectionCard>
              <StepDots items={stepDots} />
            </SectionCard>

            {payment.changed ? (
              <View className="flex-row items-center gap-2 rounded-2xl bg-danger-subtle px-4 py-3">
                <AlertTriangle size={16} color={c.dangerForeground} />
                <Text variant="body-sm" tone="danger" className="flex-1">
                  磅单已变化，请核对后退回
                </Text>
              </View>
            ) : null}

            {(payment.state === 'confirmed' || payment.state === 'paid') &&
            (confirmedText || payment.confirmedByName) ? (
              <View className="flex-row items-center gap-2 rounded-2xl bg-success-subtle px-4 py-3">
                <CheckCircle2 size={16} color={c.successForeground} />
                <Text variant="body-sm" tone="success" tabular className="flex-1">
                  {[
                    '收款已确认',
                    payment.confirmedByName ? `确认人 ${payment.confirmedByName}` : '',
                    confirmedText,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            ) : null}

            <SectionCard title="付款信息" icon={FileText}>
              <KeyValueGroup divided items={infoItems} />
            </SectionCard>

            <SectionCard>
              <RemoteProofGallery proofIds={proofIds} title="付款凭证" />
            </SectionCard>

            <SectionCard
              title="关联磅单"
              icon={ReceiptText}
              meta={`${payment.lines.length} 车`}
            >
              <SettlementBreakdown
                rows={payment.lines}
                title=""
                flat
                collapsible={false}
                onPressTicket={setPreviewTicket}
              />
            </SectionCard>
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
              <View className="flex-row gap-3">
                <Button
                  variant="tonal"
                  size="sm"
                  label="取消"
                  className="flex-1 rounded-full"
                  disabled={mutation.isPending}
                  onPress={() => {
                    setReturnOpen(false);
                    setReason('');
                  }}
                />
                <Button
                  variant="destructive"
                  size="sm"
                  label="确认退回"
                  className="flex-[1.5] rounded-full"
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
