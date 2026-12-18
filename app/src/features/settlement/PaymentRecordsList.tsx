import React, { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { AlertCircle, ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import { SectionCard, StatusBadge } from '@/components/shared';
import {
  groupPaymentsByDay,
  money,
  monthDayLabel,
  paymentRecordView,
  paymentStatusLabel,
  statusTone,
  tons,
  type PaymentDayGroup,
} from './format';
import type { Payment } from './types';

export interface PaymentRecordsListProps {
  payments: Payment[];
  onPressPayment: (payment: Payment) => void;
}

function PaymentRecordRow({
  payment,
  onPress,
}: {
  payment: Payment;
  onPress: () => void;
}) {
  const c = useThemeColors();
  const { totalAmount, totalKg, proofCount, createdDate, priceLabel, remarkText } =
    paymentRecordView(payment);
  const metaParts = [priceLabel, `${payment.lines.length} 车`, `${proofCount} 张凭证`].filter(
    Boolean,
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${payment.name} ${paymentStatusLabel(payment)} ${money(totalAmount)}`}
      onPress={onPress}
      className="min-h-[56px] gap-1.5 px-4 py-3.5 active:bg-surface-secondary"
    >
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
          <Text variant="body-strong" numberOfLines={1} className="font-semibold">
            {payment.name}
          </Text>
          <StatusBadge label={paymentStatusLabel(payment)} tone={statusTone(payment.state)} />
          {payment.changed ? <StatusBadge label="磅单已变化" tone="danger" /> : null}
        </View>
        <View className="flex-none flex-row items-center gap-1">
          <Text variant="title-sm" tabular className="font-semibold">
            {money(totalAmount)}
          </Text>
          <ChevronRight size={16} color={c.foregroundTertiary} />
        </View>
      </View>

      <View className="flex-row items-center justify-between gap-3">
        <Text
          variant="caption"
          tone="secondary"
          tabular
          numberOfLines={1}
          className="flex-1"
        >
          {createdDate ? `提交于 ${monthDayLabel(createdDate)}` : '提交日期未知'}
        </Text>
        <Text variant="body-sm" tabular className="font-semibold">
          {tons(totalKg)}
        </Text>
      </View>

      {metaParts.length > 0 ? (
        <Text variant="caption" tone="tertiary" tabular>
          {metaParts.join(' · ')}
        </Text>
      ) : null}

      {remarkText ? (
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          备注：{remarkText}
        </Text>
      ) : null}

      {payment.reason ? (
        <View className="mt-0.5 flex-row items-center gap-1.5 rounded-lg bg-warning-subtle px-2.5 py-1.5">
          <AlertCircle size={13} color={c.warningForeground} />
          <Text variant="caption" tone="warning" numberOfLines={1} className="flex-1">
            {payment.reason}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function PaymentDayCard({
  group,
  onPressPayment,
}: {
  group: PaymentDayGroup;
  onPressPayment: (payment: Payment) => void;
}) {
  return (
    <SectionCard contentPadding="none">
      <View className="flex-row items-center justify-between gap-3 bg-surface-secondary/70 px-4 py-2.5">
        <Text variant="body-sm" tabular className="font-semibold">
          {group.label}
        </Text>
        <Text variant="caption" tone="secondary" tabular>
          {group.payments.length} 单 · {money(group.totalAmount)}
        </Text>
      </View>
      {group.payments.map((payment, index) => (
        <React.Fragment key={payment.id}>
          {index > 0 ? <Separator /> : null}
          <PaymentRecordRow payment={payment} onPress={() => onPressPayment(payment)} />
        </React.Fragment>
      ))}
    </SectionCard>
  );
}

/** 员工端付款记录：按磅单结算日期分组，每组一张无边框微影卡，组头汇总当日单数与金额。 */
export function PaymentRecordsList({ payments, onPressPayment }: PaymentRecordsListProps) {
  const groups = useMemo(() => groupPaymentsByDay(payments), [payments]);
  return (
    <View className="gap-3">
      {groups.map((group) => (
        <PaymentDayCard
          key={group.day || 'unknown'}
          group={group}
          onPressPayment={onPressPayment}
        />
      ))}
    </View>
  );
}
