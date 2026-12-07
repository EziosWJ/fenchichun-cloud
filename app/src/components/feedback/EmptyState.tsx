import React from 'react';
import { View } from 'react-native';
import { Inbox } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Text } from '@/components/ui';

export interface EmptyStateProps {
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  title = '暂无数据',
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  const colors = useThemeColors();

  return (
    <View className="items-center px-6 py-10">
      <View className="h-12 w-12 items-center justify-center rounded-full bg-surface-secondary">
        <Inbox size={24} color={colors.foregroundTertiary} />
      </View>
      <Text variant="body-strong" className="mt-3 text-center">
        {title}
      </Text>
      {description ? (
        <Text variant="body-sm" tone="secondary" className="mt-1.5 text-center">
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} variant="secondary" size="sm" onPress={onAction} className="mt-4" />
      ) : null}
    </View>
  );
}
