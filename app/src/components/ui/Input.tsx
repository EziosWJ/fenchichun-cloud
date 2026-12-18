import React, { useState } from 'react';
import { Pressable, Text as RNText, TextInput, View, type TextInputProps } from 'react-native';
import { Eye, EyeOff, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn } from './cn';
import { getFieldBoxClass, type FieldAppearance } from './fieldStyles';

export interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  /** 仅标记输入槽错误红框而不重复渲染错误文案（配合 FormField 使用） */
  invalid?: boolean;
  helperText?: string;
  appearance?: FieldAppearance;
  inputSize?: 'md' | 'hero';
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  leftSlot?: React.ReactNode;
  clearable?: boolean;
  onClear?: () => void;
  tabular?: boolean;
  isPassword?: boolean;
  disabled?: boolean;
  containerClassName?: string;
}

export function Input({
  label,
  error,
  invalid = false,
  helperText,
  appearance = 'filled',
  inputSize = 'md',
  prefix,
  suffix,
  leftSlot,
  clearable = false,
  onClear,
  tabular = false,
  isPassword = false,
  disabled = false,
  editable,
  containerClassName,
  className,
  value,
  onChangeText,
  onFocus,
  onBlur,
  ...rest
}: InputProps) {
  const colors = useThemeColors();
  const [hidden, setHidden] = useState(isPassword);
  const [focused, setFocused] = useState(false);

  const isEditable = editable ?? !disabled;
  const isHero = inputSize === 'hero';
  const showClear =
    clearable && isEditable && !isPassword && typeof value === 'string' && value.length > 0;

  return (
    <View className={cn('gap-1.5', containerClassName)}>
      {label ? (
        <RNText maxFontSizeMultiplier={1.8} className="text-body-sm font-medium text-foreground">
          {label}
        </RNText>
      ) : null}
      <View
        className={getFieldBoxClass({
          appearance,
          disabled: !isEditable,
          error: Boolean(error) || invalid,
          focused,
          minHeight: inputSize,
        })}
      >
        {leftSlot ? <View className="mr-2.5">{leftSlot}</View> : null}
        {prefix ? (
          typeof prefix === 'string' || typeof prefix === 'number' ? (
            <RNText
              maxFontSizeMultiplier={1.5}
              className={cn(
                'mr-1.5 font-semibold text-foreground-secondary',
                isHero ? 'text-title-sm' : 'text-body',
              )}
            >
              {prefix}
            </RNText>
          ) : (
            <View className="mr-1.5">{prefix}</View>
          )
        ) : null}
        <TextInput
          editable={isEditable}
          value={value}
          onChangeText={onChangeText}
          placeholderTextColor={isEditable ? colors.foregroundTertiary : colors.disabledForeground}
          secureTextEntry={isPassword ? hidden : rest.secureTextEntry}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          className={cn(
            'flex-1 py-2.5',
            isHero ? 'text-title font-semibold tabular-nums' : 'text-body',
            tabular && 'tabular-nums',
            isEditable ? 'text-foreground' : 'text-disabled-foreground',
            className,
          )}
          {...rest}
        />
        {showClear ? (
          <Pressable
            onPress={() => {
              if (onClear) {
                onClear();
              } else {
                onChangeText?.('');
              }
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="清空输入"
            className="ml-1.5 p-1"
          >
            <X size={16} color={colors.foregroundSecondary} />
          </Pressable>
        ) : null}
        {suffix ? (
          typeof suffix === 'string' || typeof suffix === 'number' ? (
            <RNText
              maxFontSizeMultiplier={1.5}
              className="ml-1.5 text-body-sm font-medium text-foreground-secondary"
            >
              {suffix}
            </RNText>
          ) : (
            <View className="ml-1.5">{suffix}</View>
          )
        ) : null}
        {isPassword ? (
          <Pressable
            onPress={() => setHidden((prev) => !prev)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={hidden ? '显示密码' : '隐藏密码'}
            className="ml-2 p-1"
          >
            {hidden ? (
              <Eye size={18} color={colors.foregroundSecondary} />
            ) : (
              <EyeOff size={18} color={colors.foregroundSecondary} />
            )}
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <RNText maxFontSizeMultiplier={1.8} className="text-caption text-danger-foreground">
          {error}
        </RNText>
      ) : helperText ? (
        <RNText maxFontSizeMultiplier={1.8} className="text-caption text-foreground-secondary">
          {helperText}
        </RNText>
      ) : null}
    </View>
  );
}
