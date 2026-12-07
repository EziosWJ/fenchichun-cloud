import React from 'react';
import { View } from 'react-native';
import { AlertCircle } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Text } from '@/components/ui';

export interface ErrorStateProps {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = '加载失败',
  message,
  retryLabel = '重新加载',
  onRetry,
}: ErrorStateProps) {
  const colors = useThemeColors();

  return (
    <View className="items-center rounded-xl border border-danger-border bg-danger-subtle px-5 py-6">
      <AlertCircle size={28} color={colors.dangerForeground} />
      <Text variant="body-strong" tone="danger" className="mt-2.5 text-center">
        {title}
      </Text>
      <Text variant="body-sm" tone="secondary" className="mt-1 text-center">
        {message}
      </Text>
      {onRetry ? (
        <Button label={retryLabel} variant="secondary" size="sm" onPress={onRetry} className="mt-4" />
      ) : null}
    </View>
  );
}
