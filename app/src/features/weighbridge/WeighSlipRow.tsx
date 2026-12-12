import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight, Clock } from 'lucide-react-native';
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
  tone: 'success' | 'info' | 'danger';
} {
  if (item.status === 'void') return { label: '已作废', tone: 'danger' };
  if (item.ticket.previousTicketNo) return { label: '重开', tone: 'info' };
  return { label: '', tone: 'success' };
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
  const directionTextTone: 'brand' | 'success' = isOutbound ? 'brand' : 'success';
  const material = ticket.materialName || ticket.materialCode || '—';
  const party = ticket.partyName || '—';
  const isVoid = item.status === 'void';

  const dotClass = isVoid ? 'bg-danger' : ticket.previousTicketNo ? 'bg-brand-text' : 'bg-success';
  const directionBadgeClass = isOutbound
    ? 'border-brand-text/40 bg-brand-subtle'
    : 'border-success-border bg-success-subtle';

  const secondClock = beijingClockOf(ticket.secondWeighedAt ?? ticket.secondConfirmedAt);
  const firstClock = beijingClockOf(ticket.firstWeighedAt ?? ticket.firstConfirmedAt);
  const weighHint = secondClock
    ? `回磅 ${secondClock}`
    : firstClock
      ? `首磅 ${firstClock}`
      : '';

  return (
    <Pressable
      onPress={() => onPress?.(item)}
      accessibilityRole="button"
      accessibilityLabel={`查看过磅单 ${ticket.plate} ${issuedClock} 净重 ${net} 吨`}
      className={cn('px-3.5 py-2.5 active:bg-surface-secondary', isVoid && 'opacity-70')}
    >
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
          <View className={cn('h-1.5 w-1.5 flex-none rounded-full', dotClass)} />
          <Text variant="body-strong" className="text-[17px] font-semibold" numberOfLines={1}>
            {ticket.plate}
          </Text>
          {status.label ? (
            <StatusBadge label={status.label} tone={status.tone} className="px-1.5 py-0.5" />
          ) : null}
          {isManualSupplement ? (
            <StatusBadge label="补单" tone="warning" className="px-1.5 py-0.5" />
          ) : null}
        </View>

        <View className="flex-none flex-row items-center gap-1 rounded-md bg-surface-secondary px-1.5 py-0.5">
          <Clock size={11} strokeWidth={1.9} color={colors.foregroundSecondary} />
          <Text variant="caption" tone="secondary" tabular>
            {issuedClock}
          </Text>
        </View>
      </View>

      <View className="mt-2 flex-row overflow-hidden rounded-[10px] border border-border/70">
        <View className="min-w-0 flex-1 px-2.5 py-2">
          <Text variant="caption" tone="tertiary">物料 / 往来</Text>
          <Text variant="body-sm" className="mt-0.5 font-medium" numberOfLines={1}>
            {material}
          </Text>
          <Text variant="caption" tone="secondary" className="mt-0.5" numberOfLines={1}>
            {party}
          </Text>
        </View>

        <View className="w-[120px] flex-none border-l border-border/70 bg-surface-secondary/45 px-2.5 py-2">
          <Text variant="caption" tone="tertiary">净重</Text>
          <View className="mt-0.5 flex-row items-baseline gap-1">
            <Text variant="title" tabular className="font-bold" numberOfLines={1}>
              {net}
            </Text>
            <Text variant="caption" tone="secondary">吨</Text>
          </View>
        </View>
      </View>

      <View className="mt-1.5 flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
          <View className={cn('rounded border px-1.5 py-0.5', directionBadgeClass)}>
            <Text variant="caption" tone={directionTextTone} className="text-[10px] font-semibold">
              {directionLabel}
            </Text>
          </View>
          <Text variant="caption" tone="tertiary" numberOfLines={1} className="flex-1">
            {ticket.ticketNo}
            {weighHint ? ` · ${weighHint}` : ''}
          </Text>
        </View>
        <ChevronRight size={15} strokeWidth={1.8} color={colors.foregroundTertiary} />
      </View>
    </Pressable>
  );
}
