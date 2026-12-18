import { useReducedMotion } from 'react-native-reanimated';
import React from 'react';
import { Modal, Pressable, View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Text } from '@/components/ui';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  visible,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const reduceMotion = useReducedMotion();
  const colors = useThemeColors();

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'fade'}
      statusBarTranslucent
      onRequestClose={() => {
        if (!loading) onCancel();
      }}
    >
      <Pressable
        onPress={() => {
          if (!loading) onCancel();
        }}
        className="flex-1 items-center justify-center bg-black/50 px-6"
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          className="w-full max-w-form rounded-3xl bg-surface-elevated p-6 shadow-xl dark:border dark:border-border/60"
        >
          <View className="flex-row items-start gap-3">
            {destructive ? (
              <View className="mt-0.5 h-10 w-10 items-center justify-center rounded-full bg-danger-subtle">
                <AlertTriangle size={20} color={colors.dangerForeground} />
              </View>
            ) : null}
            <View className="flex-1">
              <Text variant="title-sm" className="font-semibold">
                {title}
              </Text>
              <Text variant="body-sm" tone="secondary" className="mt-2 leading-5">
                {description}
              </Text>
            </View>
          </View>

          <View className="mt-6 flex-row gap-3">
            <Button
              label={cancelLabel}
              variant="tonal"
              size="sm"
              disabled={loading}
              onPress={onCancel}
              className="flex-1 rounded-full"
            />
            <Button
              label={confirmLabel}
              variant={destructive ? 'destructive' : 'primary'}
              size="sm"
              loading={loading}
              onPress={onConfirm}
              className="flex-1 rounded-full"
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
