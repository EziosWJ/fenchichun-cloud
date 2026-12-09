import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight, Scale } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import { StatusBadge } from '@/components/shared';
import { calcFinalNet } from './api';
import { ticketMoment } from './display';
import type { TicketResult } from './types';

export interface WeighSlipRowProps {
  item: TicketResult;
  onPress?: (item: TicketResult) => void;
}

function statusMeta(item: TicketResult): {
  label: string;
  tone: 'success' | 'info' | 'danger';
} {
  if (item.status === 'void') return { label: '已作废', tone: 'danger' };
  if (item.ticket.previousTicketNo) return { label: '重开', tone: 'info' };
  return { label: '有效', tone: 'success' };
}

export function WeighSlipRow({ item, onPress }: WeighSlipRowProps) {
  const colors = useThemeColors();
  const { ticket } = item;
  const moment = ticketMoment(ticket);
  const status = statusMeta(item);
  const net = calcFinalNet(ticket);
  const directionLabel = ticket.direction === 'outbound' ? '出厂' : '入厂';
  const material = ticket.materialName || ticket.materialCode || '—';
  const party = ticket.partyName || '—';
  const isVoid = item.status === 'void';

  return (
    <Pressable
      onPress={() => onPress?.(item)}
      accessibilityRole="button"
      accessibilityLabel={`查看过磅单 ${ticket.plate} ${moment.time} 净重 ${net} 吨`}
      className={cn(
        'flex-row items-stretch bg-surface py-3 pl-4 pr-4 active:bg-surface-secondary',
        isVoid && 'opacity-70',
      )}
    >
      <View className="w-[76px] flex-none pt-0.5">
        <Text variant="title-sm" tabular maxFontSizeMultiplier={1.3} className="font-semibold">
          {moment.time}
        </Text>
        <View className="mt-1 flex-row items-center gap-1 self-start rounded-full bg-surface-secondary px-2 py-1">
          <Scale size={12} strokeWidth={1.8} color={colors.foregroundSecondary} />
          <Text variant="caption" tone="secondary" maxFontSizeMultiplier={1.3}>
            {moment.label}
          </Text>
        </View>
      </View>

      <View className="w-px self-stretch bg-border" />

      <View className="min-w-0 flex-1 pl-2">
        <View className="flex-row flex-wrap items-center gap-1">
          <View className="rounded bg-brand-subtle px-1 py-0.5">
            <Text variant="body-strong" tabular maxFontSizeMultiplier={1.3} className="font-semibold">
              {ticket.plate}
            </Text>
          </View>
          <StatusBadge label={status.label} tone={status.tone} className="px-2" />
        </View>

        <Text
          variant="body-sm"
          tone="secondary"
          maxFontSizeMultiplier={1.5}
          numberOfLines={1}
          className="mt-1"
        >
          {party}
        </Text>
        <Text
          variant="body-sm"
          tone="secondary"
          maxFontSizeMultiplier={1.5}
          numberOfLines={1}
          className="mt-0.5"
        >
          {directionLabel} · {material}
        </Text>
      </View>

      <View className="w-px self-stretch bg-border" />

      <View className="w-[104px] flex-none items-end pl-2">
        <Text variant="caption" tone="secondary" maxFontSizeMultiplier={1.3}>
          净重
        </Text>
        <View className="mt-0.5 flex-row items-baseline gap-1">
          <Text
            variant="title"
            tabular
            maxFontSizeMultiplier={1.2}
            className="font-bold"
            numberOfLines={1}
          >
            {net}
          </Text>
          <Text variant="caption" tone="secondary">
            吨
          </Text>
        </View>
        <Text
          variant="caption"
          tone="tertiary"
          tabular
          maxFontSizeMultiplier={1.3}
          numberOfLines={1}
          className="mt-0.5"
        >
          毛{ticket.finalGross} · 皮{ticket.finalTare}
        </Text>
      </View>

      <View className="w-4 flex-none items-center justify-center self-center">
        <ChevronRight size={16} strokeWidth={1.8} color={colors.foregroundTertiary} />
      </View>
    </Pressable>
  );
}
