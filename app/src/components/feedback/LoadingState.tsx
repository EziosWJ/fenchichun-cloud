import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';

export interface LoadingStateProps {
  message?: string;
}

export function LoadingState({ message = '正在加载...' }: LoadingStateProps) {
  const colors = useThemeColors();

  return (
    <View className="flex-1 items-center justify-center py-12">
      <ActivityIndicator size="large" color={colors.brand} />
      <Text variant="body-sm" tone="secondary" className="mt-3">
        {message}
      </Text>
    </View>
  );
}
