import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';
import { StatusBadge } from '@/components/shared';
import { beijingDateOf } from '@/features/weighbridge/time';
import {
  money,
  paymentBreakdownSummary,
  paymentTotal,
  paymentWeightKg,
  status,
  statusTone,
  tons,
} from './format';
import type { Payment } from './types';

export interface PaymentRowProps {
  payment: Payment;
  showPartyName?: boolean;
  onPress: () => void;
}

export function PaymentRow({ payment, showPartyName = false, onPress }: PaymentRowProps) {
  const c = useThemeColors();
  const totalAmount = paymentTotal(payment);
  const totalKg = paymentWeightKg(payment);
  const createdDate = beijingDateOf(payment.createdAt);
  const breakdown = paymentBreakdownSummary(payment);

  const metaParts: string[] = [];
  if (showPartyName) metaParts.push(`#${payment.id}`);
  if (breakdown.dayRange) metaParts.push(breakdown.dayRange);
  else if (createdDate) metaParts.push(createdDate);
  if (breakdown.priceCount === 1 && breakdown.singlePriceCents) {
    metaParts.push(`${money(breakdown.singlePriceCents)}/吨`);
  } else if (breakdown.priceCount > 1) {
    metaParts.push(`${breakdown.priceCount} 个单价`);
  }
  metaParts.push(`${payment.lines.length} 车`);
  metaParts.push(tons(totalKg));
  metaParts.push(`${payment.transfers.length} 笔转账`);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="gap-1.5 py-3.5 active:bg-surface-secondary"
    >
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 flex-row flex-wrap items-center gap-2">
          <Text variant="body-strong" numberOfLines={1}>
            {showPartyName ? payment.name : `凭证 #${payment.id}`}
          </Text>
          <StatusBadge
            label={status[payment.state] ?? payment.state}
            tone={statusTone(payment.state)}
          />
          {payment.changed ? <StatusBadge label="磅单已变化" tone="danger" /> : null}
        </View>
        <View className="flex-row items-center gap-1">
          <Text variant="body-strong" tabular>
            {money(totalAmount)}
          </Text>
          <ChevronRight size={16} color={c.foregroundTertiary} />
        </View>
      </View>

      <Text variant="caption" tone="secondary" tabular>
        {metaParts.join(' · ')}
      </Text>

      {payment.reason ? (
        <Text variant="caption" tone="warning" numberOfLines={1}>
          {payment.reason}
        </Text>
      ) : null}
    </Pressable>
  );
}
