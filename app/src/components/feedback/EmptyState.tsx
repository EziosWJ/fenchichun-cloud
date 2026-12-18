import React from 'react';
import { View } from 'react-native';
import { Inbox, type LucideIcon } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Text } from '@/components/ui';

export interface EmptyStateProps {
  title?: string;
  description?: string;
  icon?: LucideIcon;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyState({
  title = '暂无数据',
  description,
  icon: Icon = Inbox,
  actionLabel,
  onAction,
  className,
}: EmptyStateProps) {
  const colors = useThemeColors();

  return (
    <View className={cn('items-center px-6 py-10', className)}>
      <View className="h-14 w-14 items-center justify-center rounded-full bg-surface-secondary">
        <Icon size={24} color={colors.foregroundTertiary} />
      </View>
      <Text variant="body-strong" className="mt-3 text-center font-semibold">
        {title}
      </Text>
      {description ? (
        <Text variant="body-sm" tone="secondary" className="mt-1.5 text-center">
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          variant="tonal"
          size="sm"
          onPress={onAction}
          className="mt-4 rounded-full px-5"
        />
      ) : null}
    </View>
  );
}
