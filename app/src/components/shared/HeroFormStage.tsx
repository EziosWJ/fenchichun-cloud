import React, { useState } from 'react';
import {
  Pressable,
  Text as RNText,
  TextInput,
  View,
  type LayoutChangeEvent,
  type TextInputProps,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ChevronDown, X } from 'lucide-react-native';
import { useBreakpoint, useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface HeroFormPill {
  label: string;
  value: string;
  placeholder?: string;
  onPress: () => void;
  disabled?: boolean;
  error?: string;
}

export interface HeroFormStageProps {
  /** 顶部焦点输入标题（如「申请付款金额（元）」「入厂车牌号」） */
  label: string;
  required?: boolean;
  /** 前缀（如 '¥'） */
  prefix?: string;
  value: string;
  onChangeText: (text: string) => void;
  onBlur?: TextInputProps['onBlur'];
  placeholder?: string;
  keyboardType?: TextInputProps['keyboardType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  error?: string;
  clearable?: boolean;
  /** 焦点值下方的毛玻璃辅助选择胶囊（如收款方 / 厂区） */
  pill?: HeroFormPill;
  onLayout?: (event: LayoutChangeEvent) => void;
}

/**
 * 方向 2 深藏青焦点表单头：
 * 无缝承接深藏青顶栏，直接用香槟金大号开放输入承载页面最核心的值（金额/车牌），
 * 下方配毛玻璃主选胶囊，彻底告别传统灰框表单的沉重感。
 */
export function HeroFormStage({
  label,
  required = false,
  prefix,
  value,
  onChangeText,
  onBlur,
  placeholder,
  keyboardType,
  autoCapitalize,
  error,
  clearable = true,
  pill,
  onLayout,
}: HeroFormStageProps) {
  const { isCompact, isMedium } = useBreakpoint();
  const c = useThemeColors();
  const [focused, setFocused] = useState(false);

  const hasPillValue = Boolean(pill?.value);

  return (
    <View
      onLayout={onLayout}
      className={cn(
        'overflow-hidden pb-8 pt-2',
        isCompact ? '-mx-4 px-5' : isMedium ? '-mx-6 px-6' : '-mx-8 px-8',
      )}
      style={{ backgroundColor: c.navy }}
    >
      <View
        pointerEvents="none"
        className="absolute inset-0"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="heroFormSky" x1="0" y1="0" x2="100%" y2="85%">
              <Stop stopColor={c.heroStart} offset="0" />
              <Stop stopColor={c.heroEnd} offset="1" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#heroFormSky)" />
        </Svg>
      </View>

      <View className="gap-2">
        <View className="flex-row items-center gap-1">
          <Text variant="caption" style={{ color: c.onNavySecondary }}>
            {label}
          </Text>
          {required ? (
            <Text variant="caption" style={{ color: c.champagne }}>
              *
            </Text>
          ) : null}
        </View>

        <View
          className={cn(
            'flex-row items-center border-b pb-2',
            error
              ? 'border-danger-border'
              : focused
                ? 'border-brand-foreground/60'
                : 'border-brand-foreground/20',
          )}
        >
          {prefix ? (
            <RNText
              maxFontSizeMultiplier={1.4}
              className="mr-1.5 text-[28px] font-bold"
              style={{ color: c.champagne }}
            >
              {prefix}
            </RNText>
          ) : null}
          <TextInput
            value={value}
            onChangeText={onChangeText}
            onFocus={() => setFocused(true)}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
            placeholder={placeholder}
            placeholderTextColor={c.onNavySecondary}
            keyboardType={keyboardType}
            autoCapitalize={autoCapitalize}
            selectionColor={c.champagne}
            className="flex-1 py-0.5 text-[32px] font-bold tabular-nums"
            style={{ color: c.champagne }}
          />
          {clearable && value.length > 0 ? (
            <Pressable
              onPress={() => onChangeText('')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="清空输入"
              className="ml-2 p-1"
            >
              <X size={18} color={c.onNavySecondary} />
            </Pressable>
          ) : null}
        </View>

        {error ? (
          <Text variant="caption" style={{ color: c.dangerBorder }}>
            {error}
          </Text>
        ) : null}

        {pill ? (
          <View className="mt-1.5 gap-1">
            <Pressable
              disabled={pill.disabled}
              onPress={pill.onPress}
              accessibilityRole="button"
              accessibilityLabel={pill.label}
              className={cn(
                'self-start flex-row items-center gap-1.5 rounded-full border px-3.5 py-2 active:opacity-80',
                pill.error
                  ? 'border-danger-border bg-danger/20'
                  : 'border-brand-foreground/15 bg-brand-foreground/15',
              )}
            >
              <Text variant="caption" style={{ color: c.onNavySecondary }}>
                {pill.label}：
              </Text>
              <Text
                variant="body-sm"
                numberOfLines={1}
                className="max-w-[220px] font-medium"
                style={{ color: hasPillValue ? c.onNavy : c.onNavySecondary }}
              >
                {hasPillValue ? pill.value : pill.placeholder ?? '请选择'}
              </Text>
              <ChevronDown size={15} color={c.onNavySecondary} />
            </Pressable>
            {pill.error ? (
              <Text variant="caption" style={{ color: c.dangerBorder }}>
                {pill.error}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
