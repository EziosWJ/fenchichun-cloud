import React from 'react';
import { Pressable, View } from 'react-native';
import { cn, Text } from '@/components/ui';
import { StatusBadge } from '@/components/shared';

export interface WeighingRecord {
  ticketNo: string;
  plateNo: string;
  direction: 'in' | 'out';
  materialName: string;
  counterpartyName: string;
  factoryName: string;
  grossTons: string;
  tareTons: string;
  deductTons: string;
  netTons: string;
  weighedAt: string;
  status: 'valid' | 'reopened' | 'voided';
}

const STATUS_META: Record<
  WeighingRecord['status'],
  { label: string; tone: 'success' | 'info' | 'danger' }
> = {
  valid: { label: '有效', tone: 'success' },
  reopened: { label: '重开单', tone: 'info' },
  voided: { label: '已作废', tone: 'danger' },
};

export interface WeighingRecordItemProps {
  record: WeighingRecord;
  selected?: boolean;
  onPress?: (record: WeighingRecord) => void;
}

export function WeighingRecordItem({
  record,
  selected = false,
  onPress,
}: WeighingRecordItemProps) {
  const statusMeta = STATUS_META[record.status];
  const isVoided = record.status === 'voided';

  return (
    <Pressable
      onPress={() => onPress?.(record)}
      accessibilityRole="button"
      accessibilityLabel={`${record.plateNo} ${record.materialName} 净重 ${record.netTons} 吨`}
      accessibilityState={{ selected }}
      className={cn(
        'min-h-[72px] flex-row items-center justify-between gap-3 px-4 py-3',
        selected ? 'bg-brand-subtle' : 'bg-surface active:bg-surface-secondary',
      )}
    >
      <View className="flex-1">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text variant="body-strong" tabular className="font-semibold">
            {record.plateNo}
          </Text>
          <Text variant="body-sm" className="font-medium">
            {record.materialName}
          </Text>
          <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
        </View>
        <Text variant="caption" tone="secondary" className="mt-1">
          {record.counterpartyName} · {record.factoryName} · {record.weighedAt}
        </Text>
        <Text variant="caption" tone="tertiary" tabular className="mt-0.5">
          单号 {record.ticketNo} · {record.direction === 'in' ? '入厂' : '出厂'}
        </Text>
      </View>

      <View className="items-end">
        <Text
          variant="title-sm"
          tabular
          tone={isVoided ? 'tertiary' : 'default'}
          className={cn('font-bold', isVoided && 'line-through')}
        >
          {record.netTons}
        </Text>
        <Text variant="caption" tone="secondary">
          净重(吨)
        </Text>
      </View>
    </Pressable>
  );
}
