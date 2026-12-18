import React from 'react';
import { View, type ViewProps } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface SectionCardProps extends ViewProps {
  title?: string;
  /** 可选标题左侧精致线性小图标 */
  icon?: LucideIcon;
  meta?: string;
  action?: React.ReactNode;
  /** md(默认): 内容带 px-4 pb-4；none: 供 RecordRow / FormRow 无边距铺满 */
  contentPadding?: 'none' | 'md';
}

/**
 * 全站通用无外边框纯白分组卡（方向 2）：
 * 浅色模式无硬框、配温润微投影；深色模式保留极细低对比描边。
 */
export function SectionCard({
  title,
  icon: Icon,
  meta,
  action,
  contentPadding = 'md',
  className,
  children,
  ...rest
}: SectionCardProps) {
  const colors = useThemeColors();
  const hasHeader = Boolean(title || meta || action);

  return (
    <View
      className={cn(
        'overflow-hidden rounded-2xl bg-surface shadow-sm dark:border dark:border-border/60 dark:shadow-none',
        className,
      )}
      {...rest}
    >
      {hasHeader ? (
        <View className="min-h-[48px] flex-row items-center justify-between gap-2 px-4 pt-3.5 pb-2">
          <View className="min-w-0 flex-1 flex-row items-center gap-2">
            {Icon ? <Icon size={16} color={colors.brandText} /> : null}
            {title ? (
              <Text variant="body-strong" className="font-semibold">
                {title}
              </Text>
            ) : null}
            {meta ? (
              <Text variant="caption" tone="secondary" tabular numberOfLines={1}>
                {meta}
              </Text>
            ) : null}
          </View>
          {action}
        </View>
      ) : null}

      <View
        className={cn(
          contentPadding === 'md' && (hasHeader ? 'px-4 pb-4 pt-1' : 'p-4'),
        )}
      >
        {children}
      </View>
    </View>
  );
}
