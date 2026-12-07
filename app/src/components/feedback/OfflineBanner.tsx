import React from 'react';
import { View } from 'react-native';
import { WifiOff } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';

export interface OfflineBannerProps {
  message?: string;
}

export function OfflineBanner({
  message = '当前处于离线或弱网状态，仅可浏览缓存或保存本地草稿，正式提交需联网确认',
}: OfflineBannerProps) {
  const colors = useThemeColors();

  return (
    <View className="mb-3 flex-row items-center gap-2.5 rounded-xl border border-offline-border bg-offline-subtle px-3.5 py-2.5">
      <WifiOff size={16} color={colors.offlineForeground} />
      <Text variant="body-sm" tone="offline" className="flex-1 font-medium">
        {message}
      </Text>
    </View>
  );
}
