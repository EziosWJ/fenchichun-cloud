import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import { StatusBadge } from '@/components/shared';
import { calcFinalNet } from './api';
import { ticketMoment } from './display';
import { beijingClockOf } from './time';
import type { TicketResult } from './types';

export interface WeighSlipRowProps {
  item: TicketResult;
  onPress?: (item: TicketResult) => void;
}

function statusMeta(item: TicketResult): {
  label: string;
  tone: 'info' | 'danger';
} | null {
  if (item.status === 'void') return { label: '已作废', tone: 'danger' };
  if (item.ticket.previousTicketNo) return { label: '重开', tone: 'info' };
  return null;
}

export function WeighSlipRow({ item, onPress }: WeighSlipRowProps) {
  const colors = useThemeColors();
  const { ticket } = item;
  const moment = ticketMoment(ticket);
  const issuedClock = beijingClockOf(ticket.issuedAt) || moment.time;
  const status = statusMeta(item);
  const isManualSupplement = ticket.entryType === 'manual_supplement';
  const net = calcFinalNet(ticket);
  const isOutbound = ticket.direction === 'outbound';
  const directionLabel = isOutbound ? '出厂' : '入厂';
  const material = ticket.materialName || ticket.materialCode || '—';
  const party = ticket.partyName || '—';
  const isVoid = item.status === 'void';

  const secondClock = beijingClockOf(ticket.secondWeighedAt ?? ticket.secondConfirmedAt);
  const firstClock = beijingClockOf(ticket.firstWeighedAt ?? ticket.firstConfirmedAt);
  const weighHint = secondClock
    ? `回磅 ${secondClock}`
    : firstClock
      ? `首磅 ${firstClock}`
      : '';

  const metaText = [ticket.ticketNo, weighHint].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={() => onPress?.(item)}
      accessibilityRole="button"
      accessibilityLabel={`查看过磅单 ${ticket.plate} ${issuedClock} 净重 ${net} 吨`}
      className={cn('gap-1.5 px-4 py-3.5 active:bg-surface-secondary', isVoid && 'opacity-70')}
    >
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
          <Text variant="body-strong" tabular className="font-semibold" numberOfLines={1}>
            {ticket.plate}
          </Text>
          <StatusBadge label={directionLabel} tone={isOutbound ? 'brand' : 'success'} />
          {status ? <StatusBadge label={status.label} tone={status.tone} /> : null}
          {isManualSupplement ? <StatusBadge label="补单" tone="warning" /> : null}
        </View>

        <View className="flex-none flex-row items-center gap-1">
          <Text variant="title-sm" tabular className="font-semibold">
            {net} 吨
          </Text>
          <ChevronRight size={16} strokeWidth={1.8} color={colors.foregroundTertiary} />
        </View>
      </View>

      <Text variant="body-sm" tone="secondary" numberOfLines={1}>
        {material} · {party}
      </Text>

      <View className="flex-row items-center justify-between gap-2 pt-0.5">
        <Text variant="caption" tone="tertiary" tabular numberOfLines={1} className="flex-1">
          {metaText}
        </Text>
        <Text variant="caption" tone="tertiary" tabular>
          {issuedClock}
        </Text>
      </View>
    </Pressable>
  );
}
