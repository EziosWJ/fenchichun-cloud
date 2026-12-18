import React from 'react';
import { View } from 'react-native';
import { useThemeColors } from '@/design-system';
import { cn } from '@/components/ui';

export interface ProgressBarProps {
  /** 0 ~ 1 比例，超出自动夹紧 */
  ratio: number;
  tone?: 'bronze' | 'brand' | 'success' | 'danger';
  className?: string;
}

/**
 * 精致纤细进度条（默认暖铜色，用于关联合同执行进度等轻量展示）。
 */
export function ProgressBar({ ratio, tone = 'bronze', className }: ProgressBarProps) {
  const colors = useThemeColors();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));

  const fillColor =
    tone === 'brand'
      ? colors.brand
      : tone === 'success'
        ? colors.success
        : tone === 'danger'
          ? colors.danger
          : colors.moduleSettlement;

  return (
    <View className={cn('h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary', className)}>
      <View
        className="h-full rounded-full"
        style={{ width: `${Math.round(clamped * 100)}%`, backgroundColor: fillColor }}
      />
    </View>
  );
}
