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
          className="w-full max-w-form rounded-2xl border border-border bg-surface-elevated p-5"
        >
          <View className="flex-row items-start gap-3">
            {destructive ? (
              <View className="mt-0.5 rounded-full bg-danger-subtle p-2">
                <AlertTriangle size={20} color={colors.dangerForeground} />
              </View>
            ) : null}
            <View className="flex-1">
              <Text variant="title-sm">{title}</Text>
              <Text variant="body-sm" tone="secondary" className="mt-2">
                {description}
              </Text>
            </View>
          </View>

          <View className="mt-5 flex-row justify-end gap-3">
            <Button
              label={cancelLabel}
              variant="secondary"
              size="sm"
              disabled={loading}
              onPress={onCancel}
              className="min-w-[88px]"
            />
            <Button
              label={confirmLabel}
              variant={destructive ? 'destructive' : 'primary'}
              size="sm"
              loading={loading}
              onPress={onConfirm}
              className="min-w-[88px]"
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
