import React from 'react';
import { View } from 'react-native';
import { AlertCircle } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Text } from '@/components/ui';

export interface ErrorStateProps {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = '加载失败',
  message,
  retryLabel = '重新加载',
  onRetry,
  className,
}: ErrorStateProps) {
  const colors = useThemeColors();

  return (
    <View className={cn('items-center rounded-2xl bg-danger-subtle px-5 py-6', className)}>
      <View className="h-12 w-12 items-center justify-center rounded-full bg-surface/80 dark:bg-surface/25">
        <AlertCircle size={24} color={colors.dangerForeground} />
      </View>
      <Text variant="body-strong" tone="danger" className="mt-3 text-center font-semibold">
        {title}
      </Text>
      <Text variant="body-sm" tone="secondary" className="mt-1 text-center">
        {message}
      </Text>
      {onRetry ? (
        <Button
          label={retryLabel}
          variant="tonal"
          size="sm"
          onPress={onRetry}
          className="mt-4 rounded-full px-5"
        />
      ) : null}
    </View>
  );
}
