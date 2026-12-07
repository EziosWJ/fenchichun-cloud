import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import { AlertCircle, RefreshCw } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface QrCodeBoxProps {
  uri: string;
  size?: number;
  expired?: boolean;
  expiring?: boolean;
  busy?: boolean;
  onPressRefresh?: () => void;
  accessibilityLabel?: string;
}

export function QrCodeBox({
  uri,
  size = 216,
  expired = false,
  expiring = false,
  busy = false,
  onPressRefresh,
  accessibilityLabel,
}: QrCodeBoxProps) {
  const colors = useThemeColors();
  const [imageLoading, setImageLoading] = useState(true);
  const [imageError, setImageError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const effectiveUri = uri
    ? `${uri}${uri.includes('?') ? '&' : '?'}_r=${retryKey}`
    : '';

  const handlePress = () => {
    if (imageError) {
      setImageError(false);
      setImageLoading(true);
      setRetryKey((k) => k + 1);
      return;
    }
    if (!expired && onPressRefresh) {
      onPressRefresh();
    }
  };

  return (
    <Pressable
      disabled={!imageError && (expired || !onPressRefresh)}
      onPress={handlePress}
      accessibilityRole={onPressRefresh || imageError ? 'button' : undefined}
      accessibilityLabel={
        accessibilityLabel ??
        (expired
          ? '二维码已过期'
          : onPressRefresh
            ? '点击二维码刷新'
            : '称重二维码')
      }
      className={cn(
        'relative items-center justify-center rounded-2xl border-2 p-4',
        'bg-white',
        expired
          ? 'border-danger-border'
          : expiring
            ? 'border-warning-border'
            : 'border-border',
      )}
    >
      <View style={{ width: size, height: size }} className="items-center justify-center">
        {!effectiveUri ? (
          <ActivityIndicator size="small" color={colors.brand} />
        ) : imageError ? (
          <View className="items-center justify-center gap-2 px-3">
            <AlertCircle size={28} color={colors.danger} />
            <Text variant="caption" tone="danger" className="text-center">
              二维码加载失败，点击重试
            </Text>
          </View>
        ) : (
          <>
            <Image
              key={effectiveUri}
              source={{ uri: effectiveUri }}
              style={{ width: size, height: size }}
              resizeMode="contain"
              onLoadStart={() => {
                setImageLoading(true);
                setImageError(false);
              }}
              onLoadEnd={() => setImageLoading(false)}
              onError={() => {
                setImageLoading(false);
                setImageError(true);
              }}
            />
            {imageLoading ? (
              <View className="absolute inset-0 items-center justify-center bg-white/80">
                <ActivityIndicator size="small" color={colors.brand} />
              </View>
            ) : null}
          </>
        )}
      </View>

      {expired ? (
        <View className="absolute inset-0 items-center justify-center rounded-2xl bg-black/65 px-4">
          <AlertCircle size={32} color={colors.brandForeground} />
          <Text variant="body-strong" tone="brand-foreground" className="mt-2">
            二维码已过期
          </Text>
        </View>
      ) : onPressRefresh ? (
        <View className="mt-2 flex-row items-center gap-1.5">
          {busy ? (
            <ActivityIndicator size="small" color={colors.brand} />
          ) : (
            <RefreshCw size={14} color={colors.foregroundSecondary} />
          )}
          <Text variant="caption" tone="secondary">
            {busy ? '正在刷新二维码...' : '点击二维码可刷新'}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
