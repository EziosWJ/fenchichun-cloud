import React, { useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlertTriangle, CheckCircle2 } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  KeyValueGroup,
  StatusBadge,
  type KeyValueItem,
} from '@/components/shared';
import { TicketPreviewModal } from '@/features/material-stats/TicketPreviewModal';
import { beijingClockOf, beijingDateOf } from '@/features/weighbridge/time';
import {
  money,
  monthDayLabel,
  paymentProofIds,
  paymentStatusLabel,
  paymentTotal,
  paymentWeightKg,
  statusTone,
  tons,
} from './format';
import { RemoteProofGallery } from './ProofGallery';
import { SettlementBreakdown } from './SettlementBreakdown';
import type { Access, Payment, Ticket } from './types';

export interface PaymentDetailSheetProps {
  visible: boolean;
  payment: Payment | null;
  access: Access;
  onClose: () => void;
}

export function PaymentDetailSheet({
  visible,
  payment,
  access,
  onClose,
}: PaymentDetailSheetProps) {
  const router = useRouter();
  const c = useThemeColors();
  const { height } = useWindowDimensions();
  const [preview, setPreview] = useState<{ paymentId: number; ticket: Ticket } | null>(null);

  if (!visible || !payment) return null;

  const previewTicket = preview?.paymentId === payment.id ? preview.ticket : null;
  const handleClose = () => {
    setPreview(null);
    onClose();
  };

  const totalAmount = paymentTotal(payment);
  const totalKg = paymentWeightKg(payment);
  const proofIds = paymentProofIds(payment);
  const createdDate = beijingDateOf(payment.createdAt);
  const confirmedDate = payment.confirmedAt ? beijingDateOf(payment.confirmedAt) : '';
  const confirmedClock = payment.confirmedAt ? beijingClockOf(payment.confirmedAt) : '';
  const showProof = access.finance || access.confirm || access.customer;
  const canGoConfirm = access.confirm && payment.state === 'submitted';

  const infoItems: KeyValueItem[] = [
    {
      label: '收款账户标识',
      value: access.finance && payment.account ? payment.account : undefined,
      tabular: true,
      hideIfEmpty: true,
    },
    {
      label: '客户备注',
      value: payment.remark?.trim() || undefined,
      hideIfEmpty: true,
    },
  ];

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title={access.customer ? '付款凭证' : payment.name}
        subtitle={`${createdDate ? `提交于 ${monthDayLabel(createdDate)} · ` : ''}${payment.lines.length} 车 · ${tons(totalKg)}`}
        scrollable={false}
        onClose={handleClose}
        footer={
          canGoConfirm ? (
            <Button
              size="sm"
              label="去确认收款"
              className="w-full rounded-full"
              onPress={() => {
                onClose();
                router.push(`/finance/grain-settlement-confirm/${payment.id}`);
              }}
            />
          ) : undefined
        }
      >
        <ScrollView
          style={{ maxHeight: Math.round(height * 0.65) }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View className="gap-3.5 pb-2">
            <View className="flex-row items-center justify-between gap-3 rounded-2xl bg-surface-secondary/70 px-4 py-3.5">
              <View className="gap-0.5">
                <Text variant="caption" tone="secondary">
                  凭证总额
                </Text>
                <Text variant="title" tabular className="font-bold">
                  {money(totalAmount)}
                </Text>
              </View>
              <StatusBadge
                label={paymentStatusLabel(payment)}
                tone={statusTone(payment.state)}
              />
            </View>

            {payment.changed ? (
              <View className="flex-row items-center gap-2 rounded-xl bg-danger-subtle px-3.5 py-2.5">
                <AlertTriangle size={16} color={c.dangerForeground} />
                <Text variant="body-sm" tone="danger" className="flex-1">
                  磅单已变化，请核对后处理
                </Text>
              </View>
            ) : null}

            {(payment.state === 'confirmed' || payment.state === 'paid') &&
            (confirmedDate || payment.confirmedByName) ? (
              <View className="flex-row items-center gap-2 rounded-xl bg-success-subtle px-3.5 py-2.5">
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
              <View className="rounded-xl bg-warning-subtle px-3.5 py-2.5">
                <Text variant="caption" tone="warning">
                  退回原因
                </Text>
                <Text variant="body-sm" tone="warning" className="mt-0.5">
                  {payment.reason}
                </Text>
              </View>
            ) : null}

            {infoItems.some((item) => Boolean(item.value)) ? (
              <View className="rounded-2xl bg-surface-secondary/45 px-4 py-1">
                <KeyValueGroup divided items={infoItems} />
              </View>
            ) : null}

            {showProof ? <RemoteProofGallery proofIds={proofIds} title="付款凭证" /> : null}

            <Separator />

            <SettlementBreakdown
              rows={payment.lines}
              title={`关联磅单 · ${payment.lines.length} 车`}
              flat
              onPressTicket={(ticket) => setPreview({ paymentId: payment.id, ticket })}
            />
          </View>
        </ScrollView>
      </BottomSheetModal>

      <TicketPreviewModal
        visible={Boolean(previewTicket)}
        siteCode={previewTicket?.site ?? ''}
        ticketNo={previewTicket?.number ?? ''}
        onClose={() => setPreview(null)}
      />
    </>
  );
}
