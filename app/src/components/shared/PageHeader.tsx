import React from 'react';
import { Pressable, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import { OverflowMenu, type OverflowAction } from './OverflowMenu';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightSlot?: React.ReactNode;
  /** 超出底栏容量的低频动作，自动收口为右上角「···」菜单 */
  actions?: readonly OverflowAction[];
  /** default: 页面正文内左对齐标题；sticky: 固定顶栏居中对称态 */
  variant?: 'default' | 'sticky';
  /** default: 浅色清爽顶栏；navy: 深藏青顶栏（与列表深蓝头 / HeroFormStage / DetailHero 无缝衔接） */
  tone?: 'default' | 'navy';
  /** sticky 模式下是否展示底部极细分割线 */
  bordered?: boolean;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  onBack,
  rightSlot,
  actions,
  variant = 'default',
  tone = 'default',
  bordered = false,
  className,
}: PageHeaderProps) {
  const colors = useThemeColors();
  const isSticky = variant === 'sticky';
  const isNavy = tone === 'navy';
  const hasActions = Boolean(actions && actions.length > 0);
  const hasRight = Boolean(rightSlot || hasActions);

  if (isSticky) {
    return (
      <View
        className={cn(
          'min-h-[52px] flex-row items-center justify-between py-1',
          bordered && (isNavy ? 'border-b border-brand-foreground/10' : 'border-b border-border/50'),
          className,
        )}
      >
        <View className="min-w-[44px] items-start">
          {onBack ? (
            <Pressable
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="返回上一页"
              hitSlop={8}
              className={cn(
                '-ml-2 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl',
                isNavy ? 'active:opacity-70' : 'active:bg-surface-secondary',
              )}
            >
              <ArrowLeft size={20} color={isNavy ? colors.onNavy : colors.foreground} />
            </Pressable>
          ) : null}
        </View>

        <View className="min-w-0 flex-1 items-center px-2">
          <Text
            variant="body-strong"
            numberOfLines={1}
            className="text-center text-[17px] font-semibold"
            style={isNavy ? { color: colors.onNavy } : undefined}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              variant="caption"
              tone={isNavy ? undefined : 'secondary'}
              numberOfLines={1}
              className="mt-0.5 text-center"
              style={isNavy ? { color: colors.onNavySecondary } : undefined}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        <View className="-mr-2 min-w-[44px] flex-row items-center justify-end gap-1">
          {rightSlot}
          {hasActions ? <OverflowMenu actions={actions!} tone={tone} /> : null}
        </View>
      </View>
    );
  }

  const alignWithBack = Boolean(onBack) && !subtitle;

  return (
    <View className={cn('mb-4 flex-row items-start justify-between gap-3', className)}>
      <View
        className={cn(
          'flex-1 flex-row gap-2.5',
          alignWithBack ? 'items-center' : 'items-start',
        )}
      >
        {onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="返回上一页"
            hitSlop={8}
            className="min-h-[44px] min-w-[44px] items-center justify-center rounded-xl active:bg-surface-secondary"
          >
            <ArrowLeft size={20} color={colors.foreground} />
          </Pressable>
        ) : null}
        <View className={cn('flex-1', alignWithBack && 'min-h-[44px] justify-center')}>
          <Text variant="title" className="font-semibold">
            {title}
          </Text>
          {subtitle ? (
            <Text variant="body-sm" tone="secondary" className="mt-1">
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      {hasRight ? (
        <View className="flex-row items-center gap-1 pt-0.5">
          {rightSlot}
          {hasActions ? <OverflowMenu actions={actions!} tone={tone} /> : null}
        </View>
      ) : null}
    </View>
  );
}
