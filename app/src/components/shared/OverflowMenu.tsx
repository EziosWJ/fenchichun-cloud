import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { MoreHorizontal, type LucideIcon } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';
import { BottomSheetModal } from './BottomSheetModal';

export interface OverflowAction {
  key: string;
  label: string;
  icon?: LucideIcon;
  destructive?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

export interface OverflowMenuProps {
  actions: readonly OverflowAction[];
  title?: string;
  tone?: 'default' | 'navy';
  accessibilityLabel?: string;
}

export function OverflowMenu({
  actions,
  title = '更多操作',
  tone = 'default',
  accessibilityLabel = '更多操作',
}: OverflowMenuProps) {
  const colors = useThemeColors();
  const [open, setOpen] = useState(false);

  if (actions.length === 0) return null;

  const iconColor = tone === 'navy' ? colors.onNavy : colors.foreground;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        hitSlop={8}
        className={cn(
          'min-h-[44px] min-w-[44px] items-center justify-center rounded-xl',
          tone === 'navy' ? 'active:opacity-70' : 'active:bg-surface-secondary',
        )}
      >
        <MoreHorizontal size={20} color={iconColor} />
      </Pressable>

      <BottomSheetModal visible={open} title={title} onClose={() => setOpen(false)}>
        <View className="overflow-hidden rounded-2xl bg-surface dark:border dark:border-border/60">
          {actions.map((action, idx) => {
            const Icon = action.icon;
            const labelTone = action.disabled
              ? 'disabled'
              : action.destructive
                ? 'danger'
                : 'default';
            const rowIconColor = action.disabled
              ? colors.disabledForeground
              : action.destructive
                ? colors.dangerForeground
                : colors.foregroundSecondary;

            return (
              <React.Fragment key={action.key}>
                {idx > 0 ? <Separator /> : null}
                <Pressable
                  disabled={action.disabled}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: Boolean(action.disabled) }}
                  onPress={() => {
                    setOpen(false);
                    action.onPress();
                  }}
                  className={cn(
                    'min-h-[52px] flex-row items-center gap-3 px-4 py-3',
                    action.disabled ? 'opacity-50' : 'active:bg-surface-secondary',
                  )}
                >
                  {Icon ? <Icon size={18} color={rowIconColor} /> : null}
                  <Text variant="body" tone={labelTone} className="flex-1 font-medium">
                    {action.label}
                  </Text>
                </Pressable>
              </React.Fragment>
            );
          })}
        </View>
      </BottomSheetModal>
    </>
  );
}
