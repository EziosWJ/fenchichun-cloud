import React from 'react';
import { Pressable, View } from 'react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface MetricSummaryItem {
  key?: string;
  label: string;
  value: string;
  tone?: 'default' | 'brand' | 'accent' | 'success' | 'warning' | 'danger';
  onPress?: () => void;
}

export interface MetricSummaryStripProps {
  items: readonly MetricSummaryItem[];
  /** surface(默认浅底纯白无框微影卡) / navy(深藏青头部毛玻璃容器) */
  tone?: 'surface' | 'navy';
  className?: string;
}

/**
 * 2~4 栏等宽指标条（带竖向细分割线与 tabular-nums 等宽排版）：
 * 支持 surface（纯白浮影卡）与 navy（深蓝头毛玻璃）双态，复用于详情摘要头与统计顶栏。
 */
export function MetricSummaryStrip({
  items,
  tone = 'surface',
  className,
}: MetricSummaryStripProps) {
  const colors = useThemeColors();
  const isNavy = tone === 'navy';

  if (items.length === 0) return null;

  return (
    <View
      className={cn(
        'flex-row items-center rounded-2xl py-2.5',
        isNavy
          ? 'border border-brand-foreground/15 bg-brand-foreground/10'
          : 'bg-surface shadow-sm dark:border dark:border-border/60 dark:shadow-none',
        className,
      )}
    >
      {items.map((item, idx) => {
        const dividerClass =
          idx > 0
            ? isNavy
              ? 'border-l border-brand-foreground/15'
              : 'border-l border-border/70'
            : undefined;

        const surfaceValueTone =
          item.tone === 'brand' ||
          item.tone === 'success' ||
          item.tone === 'warning' ||
          item.tone === 'danger'
            ? item.tone
            : 'default';

        const valueStyle = isNavy
          ? {
              color:
                item.tone === 'danger' || item.tone === 'accent'
                  ? colors.champagne
                  : colors.onNavy,
            }
          : item.tone === 'accent'
            ? { color: colors.moduleSettlement }
            : undefined;

        const content = (
          <View className={cn('min-w-0 flex-1 items-center px-1.5', dividerClass)}>
            <Text
              variant="caption"
              tone={isNavy ? undefined : 'secondary'}
              numberOfLines={1}
              style={isNavy ? { color: colors.onNavySecondary } : undefined}
            >
              {item.label}
            </Text>
            <Text
              variant="body-sm"
              tabular
              tone={isNavy ? undefined : surfaceValueTone}
              numberOfLines={1}
              className="mt-0.5 font-semibold"
              style={valueStyle}
            >
              {item.value}
            </Text>
          </View>
        );

        if (!item.onPress) {
          return <React.Fragment key={item.key ?? `${item.label}-${idx}`}>{content}</React.Fragment>;
        }

        return (
          <Pressable
            key={item.key ?? `${item.label}-${idx}`}
            onPress={item.onPress}
            accessibilityRole="button"
            className="min-w-0 flex-1 active:opacity-75"
          >
            {content}
          </Pressable>
        );
      })}
    </View>
  );
}
