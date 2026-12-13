import { useReducedMotion } from 'react-native-reanimated';
import React from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';

export interface BottomSheetModalProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  scrollable?: boolean;
  className?: string;
}

export function BottomSheetModal({
  visible,
  title,
  subtitle,
  onClose,
  children,
  footer,
  scrollable = true,
  className,
}: BottomSheetModalProps) {
  const reduceMotion = useReducedMotion();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable onPress={onClose} className="flex-1 justify-end bg-black/50">
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          className={cn(
            'max-h-[85%] w-full self-center rounded-t-2xl border-t border-border bg-surface-elevated md:max-w-form',
            className,
          )}
        >
          <View className="flex-row items-center justify-between gap-3 px-5 pb-3 pt-4">
            <View className="flex-1">
              <Text variant="title-sm" className="font-semibold">
                {title}
              </Text>
              {subtitle ? (
                <Text variant="caption" tone="secondary" className="mt-0.5">
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="关闭"
              hitSlop={8}
              className="min-h-[40px] min-w-[40px] items-center justify-center rounded-xl active:bg-surface-secondary"
            >
              <X size={20} color={colors.foregroundSecondary} />
            </Pressable>
          </View>

          <Separator />

          {scrollable ? (
            <ScrollView
              className="px-5 py-4"
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
          ) : (
            <View className="px-5 py-4">{children}</View>
          )}

          {footer ? (
            <>
              <Separator />
              <View className="px-5 pt-3">{footer}</View>
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
