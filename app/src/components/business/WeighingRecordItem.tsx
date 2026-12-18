import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight, Scale } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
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
  const colors = useThemeColors();
  const statusMeta = STATUS_META[record.status];
  const isVoided = record.status === 'voided';
  const iconColor = record.direction === 'in' ? colors.moduleSite : colors.moduleSettlement;

  return (
    <Pressable
      onPress={() => onPress?.(record)}
      accessibilityRole="button"
      accessibilityLabel={`${record.plateNo} ${record.materialName} 净重 ${record.netTons} 吨`}
      accessibilityState={{ selected }}
      className={cn(
        'min-h-[76px] flex-row items-start gap-3 px-4 py-3.5',
        selected ? 'bg-brand-subtle' : 'bg-surface active:bg-surface-secondary',
      )}
    >
      <View
        className="mt-0.5 h-10 w-10 items-center justify-center rounded-xl"
        style={{ backgroundColor: `${iconColor}1f` }}
      >
        <Scale size={19} color={iconColor} />
      </View>

      <View className="min-w-0 flex-1 gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
            <Text variant="body-strong" tabular numberOfLines={1} className="font-semibold">
              {record.plateNo}
            </Text>
            <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
          </View>

          <View className="flex-row items-center gap-1">
            <View className="items-end">
              <Text
                variant="title-sm"
                tabular
                tone={isVoided ? 'tertiary' : 'default'}
                className={cn('font-semibold', isVoided && 'line-through')}
              >
                {record.netTons} 吨
              </Text>
            </View>
            {onPress ? <ChevronRight size={16} color={colors.foregroundTertiary} /> : null}
          </View>
        </View>

        <Text variant="body-sm" tone="secondary" numberOfLines={1}>
          {record.materialName} · {record.counterpartyName}
        </Text>

        <View className="flex-row items-center justify-between gap-2 pt-0.5">
          <Text variant="caption" tone="tertiary" tabular numberOfLines={1} className="flex-1">
            {record.ticketNo} · {record.direction === 'in' ? '入厂' : '出厂'} · {record.factoryName}
          </Text>
          <Text variant="caption" tone="tertiary" tabular>
            {record.weighedAt}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}
