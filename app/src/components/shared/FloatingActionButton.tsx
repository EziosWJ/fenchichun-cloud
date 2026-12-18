import React from 'react';
import { Pressable, View } from 'react-native';
import { Plus, type LucideIcon } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface FloatingActionButtonProps {
  label: string;
  icon?: LucideIcon;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  className?: string;
}

/**
 * 列表页右下角悬浮胶囊新建按钮（方向 2 藏蓝香槟金风格）：
 * 深藏青胶囊配香槟金圆形图标徽标与纯白文案，单手拇指直接可触达。
 */
export function FloatingActionButton({
  label,
  icon: Icon = Plus,
  onPress,
  disabled = false,
  accessibilityLabel,
  className,
}: FloatingActionButtonProps) {
  const colors = useThemeColors();

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      className={cn(
        'min-h-[50px] flex-row items-center justify-center gap-2 rounded-full pl-3 pr-5 shadow-lg active:opacity-85',
        disabled && 'opacity-50',
        className,
      )}
      style={{ backgroundColor: colors.navy }}
    >
      <View
        className="h-7 w-7 items-center justify-center rounded-full"
        style={{ backgroundColor: colors.champagne }}
      >
        <Icon size={16} color={colors.navy} />
      </View>
      <Text
        variant="body-sm"
        maxFontSizeMultiplier={1.3}
        className="font-semibold"
        style={{ color: colors.onNavy }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
