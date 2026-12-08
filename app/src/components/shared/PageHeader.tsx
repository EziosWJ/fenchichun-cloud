import React from 'react';
import { Pressable, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightSlot?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  onBack,
  rightSlot,
  className,
}: PageHeaderProps) {
  const colors = useThemeColors();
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
      {rightSlot ? <View className="pt-0.5">{rightSlot}</View> : null}
    </View>
  );
}
