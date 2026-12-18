import React from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { ArrowRight, Check, type LucideIcon } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface DockAction {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  /** primary 右侧精致小图标（默认 arrow / check / none） */
  icon?: 'arrow' | 'check' | 'none' | LucideIcon;
}

export interface FloatingActionDockProps {
  /** 主操作（必选） */
  primary: DockAction;
  /** 次操作（可选，存在时启用深藏青双操作底岛） */
  secondary?: DockAction;
  /** 底岛上方居中轻量提示（如「待您审批 · 总经理审批」） */
  hint?: string;
  className?: string;
}

/**
 * 方向 2 悬浮操作底岛：
 * - 单主操作：纯香槟金全圆角胶囊 + 深藏青文字与图标（无外层粗黑框）；
 * - 双操作：纤细深藏青悬浮胶囊底岛（p-1），左次操作 + 右香槟金主胶囊。
 */
export function FloatingActionDock({
  primary,
  secondary,
  hint,
  className,
}: FloatingActionDockProps) {
  const colors = useThemeColors();
  const primaryDisabled = Boolean(primary.disabled || primary.loading);
  const secondaryDisabled = Boolean(secondary?.disabled || secondary?.loading);
  const isDual = Boolean(secondary);

  const renderIcon = (color: string) => {
    if (primary.loading) {
      return <ActivityIndicator size="small" color={color} />;
    }
    if (primary.icon === 'none') return null;
    if (primary.icon === 'check') return <Check size={16} color={color} />;
    if (!primary.icon || primary.icon === 'arrow') return <ArrowRight size={16} color={color} />;
    const CustomIcon = primary.icon;
    return <CustomIcon size={16} color={color} />;
  };

  return (
    <View pointerEvents="box-none" className={cn('gap-2', className)}>
      {hint ? (
        <View className="items-center">
          <View className="rounded-full bg-background/95 px-3 py-1">
            <Text variant="caption" tone="secondary" className="font-medium">
              {hint}
            </Text>
          </View>
        </View>
      ) : null}

      {isDual && secondary ? (
        <View
          className="flex-row items-center gap-1.5 rounded-full p-1 shadow-lg"
          style={{ backgroundColor: colors.navy }}
        >
          <Pressable
            disabled={secondaryDisabled}
            onPress={secondary.onPress}
            accessibilityRole="button"
            accessibilityState={{ disabled: secondaryDisabled, busy: Boolean(secondary.loading) }}
            className={cn(
              'min-h-[46px] flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-brand-foreground/10 px-4 active:opacity-75',
              secondaryDisabled && 'opacity-45',
            )}
          >
            {secondary.loading ? (
              <ActivityIndicator size="small" color={colors.onNavy} />
            ) : null}
            <Text
              variant="body-sm"
              maxFontSizeMultiplier={1.3}
              className="font-semibold"
              style={{
                color: secondary.destructive ? colors.dangerBorder : colors.onNavySecondary,
              }}
            >
              {secondary.label}
            </Text>
          </Pressable>

          <Pressable
            disabled={primaryDisabled}
            onPress={primary.onPress}
            accessibilityRole="button"
            accessibilityState={{ disabled: primaryDisabled, busy: Boolean(primary.loading) }}
            className={cn(
              'min-h-[46px] flex-[1.55] flex-row items-center justify-center gap-1.5 rounded-full px-5 active:opacity-85',
              primaryDisabled && 'opacity-50',
            )}
            style={{
              backgroundColor: primary.destructive ? colors.danger : colors.champagne,
            }}
          >
            <Text
              variant="body"
              maxFontSizeMultiplier={1.3}
              className="font-semibold"
              style={{
                color: primary.destructive ? colors.brandForeground : colors.navy,
              }}
            >
              {primary.label}
            </Text>
            {renderIcon(primary.destructive ? colors.brandForeground : colors.navy)}
          </Pressable>
        </View>
      ) : (
        <Pressable
          disabled={primaryDisabled}
          onPress={primary.onPress}
          accessibilityRole="button"
          accessibilityState={{ disabled: primaryDisabled, busy: Boolean(primary.loading) }}
          className={cn(
            'min-h-[52px] flex-row items-center justify-center gap-2 rounded-full px-6 shadow-md active:opacity-85',
            primaryDisabled && 'opacity-50',
          )}
          style={{
            backgroundColor: primary.destructive ? colors.danger : colors.champagne,
          }}
        >
          <Text
            variant="body"
            maxFontSizeMultiplier={1.3}
            className="font-semibold"
            style={{
              color: primary.destructive ? colors.brandForeground : colors.navy,
            }}
          >
            {primary.label}
          </Text>
          {renderIcon(primary.destructive ? colors.brandForeground : colors.navy)}
        </Pressable>
      )}
    </View>
  );
}
