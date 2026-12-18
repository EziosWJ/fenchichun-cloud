import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';
import { StatusBadge } from '@/components/shared';
import {
  money,
  paymentRecordView,
  paymentStatusLabel,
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
  const { totalAmount, totalKg, proofCount, dateLabel, priceLabel, remarkText } =
    paymentRecordView(payment);

  if (!showPartyName) {
    const detailParts = [
      `${payment.lines.length} 车`,
      tons(totalKg),
      priceLabel,
      `${proofCount} 张凭证`,
    ].filter(Boolean);

    return (
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        className="min-h-[56px] justify-center gap-1.5 py-3.5 active:bg-surface-secondary"
      >
        <View className="flex-row items-center justify-between gap-2">
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-2">
            {dateLabel ? (
              <Text variant="title-sm" tabular numberOfLines={1}>
                {dateLabel}
              </Text>
            ) : null}
            <StatusBadge label={paymentStatusLabel(payment)} tone={statusTone(payment.state)} />
            {payment.changed ? <StatusBadge label="磅单已变化" tone="danger" /> : null}
          </View>
          <View className="flex-none flex-row items-center gap-1">
            <Text variant="body-strong" tabular>
              {money(totalAmount)}
            </Text>
            <ChevronRight size={16} color={c.foregroundTertiary} />
          </View>
        </View>

        <Text variant="body-sm" tone="secondary" tabular>
          {detailParts.join(' · ')}
        </Text>

        {remarkText ? (
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            备注：{remarkText}
          </Text>
        ) : null}

        {payment.reason ? (
          <Text variant="caption" tone="warning" numberOfLines={1}>
            {payment.reason}
          </Text>
        ) : null}
      </Pressable>
    );
  }

  const metaParts = [priceLabel, `${payment.lines.length} 车`].filter(Boolean);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-[56px] justify-center gap-1.5 py-3.5 active:bg-surface-secondary"
    >
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-2">
          <Text variant="title-sm" numberOfLines={1}>
            {payment.name}
          </Text>
          <StatusBadge label={paymentStatusLabel(payment)} tone={statusTone(payment.state)} />
          {payment.changed ? <StatusBadge label="磅单已变化" tone="danger" /> : null}
        </View>
        <View className="flex-none flex-row items-center gap-1">
          <Text variant="body-strong" tabular>
            {money(totalAmount)}
          </Text>
          <ChevronRight size={16} color={c.foregroundTertiary} />
        </View>
      </View>

      <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
        {dateLabel ? (
          <Text variant="body-strong" tabular>
            {dateLabel}
          </Text>
        ) : (
          <View />
        )}
        <Text variant="body-strong" tabular>
          {tons(totalKg)}
        </Text>
      </View>

      {metaParts.length > 0 ? (
        <Text variant="caption" tone="secondary" tabular>
          {metaParts.join(' · ')}
        </Text>
      ) : null}

      {remarkText ? (
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          备注：{remarkText}
        </Text>
      ) : null}

      {payment.reason ? (
        <Text variant="caption" tone="warning" numberOfLines={1}>
          {payment.reason}
        </Text>
      ) : null}
    </Pressable>
  );
}
