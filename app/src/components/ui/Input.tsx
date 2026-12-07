import React, { useState } from 'react';
import { Pressable, Text as RNText, TextInput, View, type TextInputProps } from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn } from './cn';

export interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  helperText?: string;
  leftSlot?: React.ReactNode;
  isPassword?: boolean;
  disabled?: boolean;
  containerClassName?: string;
}

export function Input({
  label,
  error,
  helperText,
  leftSlot,
  isPassword = false,
  disabled = false,
  editable,
  containerClassName,
  className,
  onFocus,
  onBlur,
  ...rest
}: InputProps) {
  const colors = useThemeColors();
  const [hidden, setHidden] = useState(isPassword);
  const [focused, setFocused] = useState(false);

  const isEditable = editable ?? !disabled;

  return (
    <View className={cn('gap-1.5', containerClassName)}>
      {label ? (
        <RNText maxFontSizeMultiplier={1.8} className="text-body-sm font-medium text-foreground">
          {label}
        </RNText>
      ) : null}
      <View
        className={cn(
          'min-h-[50px] flex-row items-center rounded-xl border px-3.5',
          !isEditable
            ? 'border-disabled-border bg-disabled'
            : error
              ? 'border-danger bg-surface'
              : focused
                ? 'border-brand bg-surface'
                : 'border-border bg-surface',
        )}
      >
        {leftSlot ? <View className="mr-2.5">{leftSlot}</View> : null}
        <TextInput
          editable={isEditable}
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
            'flex-1 py-2.5 text-body',
            isEditable ? 'text-foreground' : 'text-disabled-foreground',
            className,
          )}
          {...rest}
        />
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
