import React from 'react';
import { View } from 'react-native';
import { WifiOff } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface OfflineBannerProps {
  message?: string;
  className?: string;
}

export function OfflineBanner({
  message = '当前处于离线或弱网状态，仅可浏览缓存或保存本地草稿，正式提交需联网确认',
  className,
}: OfflineBannerProps) {
  const colors = useThemeColors();

  return (
    <View
      className={cn(
        'mb-3 flex-row items-center gap-2.5 rounded-2xl bg-offline-subtle px-4 py-3',
        className,
      )}
    >
      <WifiOff size={16} color={colors.offlineForeground} />
      <Text variant="body-sm" tone="offline" className="flex-1 font-medium">
        {message}
      </Text>
    </View>
  );
}
