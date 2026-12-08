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

const TONE_CONTAINER: Record<ToastTone, string> = {
  success: 'border-success-border bg-success-subtle',
  info: 'border-info-border bg-info-subtle',
  warning: 'border-warning-border bg-warning-subtle',
  error: 'border-danger-border bg-danger-subtle',
};

const TONE_TITLE: Record<ToastTone, 'success' | 'info' | 'warning' | 'danger'> = {
  success: 'success',
  info: 'info',
  warning: 'warning',
  error: 'danger',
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
        return <CheckCircle2 size={18} color={colors.successForeground} />;
      case 'warning':
        return <AlertTriangle size={18} color={colors.warningForeground} />;
      case 'error':
        return <XCircle size={18} color={colors.dangerForeground} />;
      default:
        return <Info size={18} color={colors.infoForeground} />;
    }
  };

  return (
    <View className="flex-1">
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
                className={cn(
                  'flex-row items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-sm',
                  TONE_CONTAINER[item.tone],
                )}
              >
                <View className="mt-0.5">{renderIcon(item.tone)}</View>
                <View className="flex-1">
                  <Text
                    variant="body-sm"
                    tone={TONE_TITLE[item.tone]}
                    className="font-semibold"
                  >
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
                  className="p-0.5"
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
