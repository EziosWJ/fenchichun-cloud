import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import {
  dismissToast,
  subscribeToasts,
  toast,
  type ToastItem,
  type ToastTone,
} from './toastStore';

const TONE_ICON_BG: Record<ToastTone, string> = {
  success: 'bg-success-subtle',
  info: 'bg-info-subtle',
  warning: 'bg-warning-subtle',
  error: 'bg-danger-subtle',
};

export function useToast() {
  return toast;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => subscribeToasts(setItems), []);

  const renderIcon = (tone: ToastTone) => {
    switch (tone) {
      case 'success':
        return <CheckCircle2 size={17} color={colors.successForeground} />;
      case 'warning':
        return <AlertTriangle size={17} color={colors.warningForeground} />;
      case 'error':
        return <XCircle size={17} color={colors.dangerForeground} />;
      default:
        return <Info size={17} color={colors.infoForeground} />;
    }
  };

  return (
    <View className="flex-1" style={{ flex: 1 }}>
      {children}
      {items.length > 0 ? (
        <View
          pointerEvents="box-none"
          style={{ top: Math.max(insets.top, 12) + 8 }}
          className="absolute inset-x-0 z-50 items-center px-4"
        >
          <View pointerEvents="box-none" className="w-full max-w-form gap-2">
            {items.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => dismissToast(item.id)}
                accessibilityRole="alert"
                className="flex-row items-center gap-3 rounded-2xl bg-surface-elevated px-3.5 py-3 shadow-md dark:border dark:border-border/60"
              >
                <View
                  className={cn(
                    'h-8 w-8 items-center justify-center rounded-full',
                    TONE_ICON_BG[item.tone],
                  )}
                >
                  {renderIcon(item.tone)}
                </View>
                <View className="flex-1">
                  <Text variant="body-sm" className="font-semibold">
                    {item.title}
                  </Text>
                  {item.message ? (
                    <Text variant="caption" tone="secondary" className="mt-0.5">
                      {item.message}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  onPress={() => dismissToast(item.id)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="关闭提示"
                  className="p-1"
                >
                  <X size={15} color={colors.foregroundTertiary} />
                </Pressable>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
