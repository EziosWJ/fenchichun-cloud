import React from 'react';
import { View } from 'react-native';
import { cn, Text } from '@/components/ui';

export interface StepDotItem {
  label: string;
  state: 'done' | 'pending' | 'danger';
}

export interface StepDotsProps {
  items: readonly StepDotItem[];
  className?: string;
}

/**
 * 带细横线连接的紧凑无框步骤点条（● 已检验 — ○ 待卸粮 — ○ 待磅单 — ○ 待开证），
 * 替代满屏带边框的 FactPill，保留多环节扫视效率同时保持视觉干净利落。
 */
export function StepDots({ items, className }: StepDotsProps) {
  return (
    <View className={cn('flex-row flex-wrap items-center gap-y-1', className)}>
      {items.map((item, idx) => (
        <React.Fragment key={`${item.label}-${idx}`}>
          {idx > 0 ? <View className="mx-1.5 h-[1px] w-2.5 bg-border" /> : null}
          <View className="flex-row items-center gap-1">
            <View
              className={cn(
                'h-2 w-2 rounded-full',
                item.state === 'danger'
                  ? 'bg-danger'
                  : item.state === 'done'
                    ? 'bg-success'
                    : 'border border-border-strong bg-transparent',
              )}
            />
            <Text
              variant="caption"
              tone={
                item.state === 'danger'
                  ? 'danger'
                  : item.state === 'done'
                    ? 'secondary'
                    : 'tertiary'
              }
              className={item.state === 'danger' ? 'font-medium' : undefined}
            >
              {item.label}
            </Text>
          </View>
        </React.Fragment>
      ))}
    </View>
  );
}
