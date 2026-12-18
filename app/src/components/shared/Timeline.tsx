import React from 'react';
import { View } from 'react-native';
import { Check, Circle, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import { StatusBadge, type StatusBadgeProps } from './StatusBadge';

export interface TimelineEntry {
  id: string | number;
  title: string;
  statusLabel?: string;
  statusTone?: StatusBadgeProps['tone'];
  actor?: string;
  time?: string;
  note?: string;
  state: 'done' | 'current' | 'pending' | 'danger';
}

export interface TimelineProps {
  entries: readonly TimelineEntry[];
  emptyText?: string;
  className?: string;
}

/**
 * 统一审批轨迹与业务流转时间轴。
 */
export function Timeline({ entries, emptyText = '暂无记录', className }: TimelineProps) {
  const colors = useThemeColors();

  if (entries.length === 0) {
    return (
      <Text variant="body-sm" tone="secondary" className={className}>
        {emptyText}
      </Text>
    );
  }

  return (
    <View className={className}>
      {entries.map((entry, idx) => {
        const isLast = idx === entries.length - 1;
        return (
          <View key={entry.id} className="flex-row gap-3">
            <View className="items-center">
              <View
                className={cn(
                  'h-7 w-7 items-center justify-center rounded-full',
                  entry.state === 'done'
                    ? 'bg-success-subtle'
                    : entry.state === 'danger'
                      ? 'bg-danger-subtle'
                      : entry.state === 'current'
                        ? 'bg-brand-subtle'
                        : 'bg-surface-secondary',
                )}
              >
                {entry.state === 'done' ? (
                  <Check size={14} color={colors.successForeground} />
                ) : entry.state === 'danger' ? (
                  <X size={14} color={colors.dangerForeground} />
                ) : (
                  <Circle
                    size={9}
                    color={
                      entry.state === 'current' ? colors.brandText : colors.foregroundTertiary
                    }
                  />
                )}
              </View>
              {!isLast ? <View className="my-1 w-[1px] flex-1 bg-border" /> : null}
            </View>

            <View className={cn('min-w-0 flex-1 gap-1', !isLast && 'pb-4')}>
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="body-strong" className="flex-1 font-medium">
                  {entry.title}
                </Text>
                {entry.statusLabel ? (
                  <StatusBadge label={entry.statusLabel} tone={entry.statusTone ?? 'neutral'} />
                ) : null}
              </View>
              {entry.actor || entry.time ? (
                <Text variant="caption" tone="secondary" tabular>
                  {[entry.actor, entry.time].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
              {entry.note ? (
                <View className="mt-1 rounded-xl bg-surface-secondary px-3 py-2">
                  <Text variant="caption">{entry.note}</Text>
                </View>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
