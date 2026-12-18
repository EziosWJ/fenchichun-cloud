import React from 'react';
import { ActivityIndicator, Pressable, Text as RNText, View, type PressableProps } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import { useThemeColors } from '@/design-system';
import { cn } from './cn';

const buttonVariants = cva('flex-row items-center justify-center gap-1.5 rounded-xl', {
  variants: {
    variant: {
      primary: 'bg-brand active:bg-brand-pressed',
      tonal: 'bg-surface-secondary active:opacity-80',
      secondary: 'border border-border-strong bg-surface active:bg-surface-secondary',
      outline: 'border border-brand-text bg-transparent active:bg-brand-subtle',
      ghost: 'bg-transparent active:bg-surface-secondary',
      destructive: 'bg-danger active:bg-danger-pressed',
    },
    size: {
      sm: 'min-h-[44px] px-3 py-2',
      md: 'min-h-[48px] px-4 py-3',
      lg: 'min-h-[52px] px-5 py-3.5',
    },
    disabled: {
      true: 'opacity-50',
      false: '',
    },
  },
  defaultVariants: {
    variant: 'primary',
    size: 'md',
    disabled: false,
  },
});

const buttonTextVariants = cva('font-semibold', {
  variants: {
    variant: {
      primary: 'text-brand-foreground',
      tonal: 'text-foreground',
      secondary: 'text-foreground',
      outline: 'text-brand-text',
      ghost: 'text-brand-text',
      destructive: 'text-brand-foreground',
    },
    size: {
      sm: 'text-body-sm',
      md: 'text-body',
      lg: 'text-body-strong',
    },
  },
  defaultVariants: {
    variant: 'primary',
    size: 'md',
  },
});

export interface ButtonProps
  extends Omit<PressableProps, 'disabled' | 'children'>,
    VariantProps<typeof buttonVariants> {
  label?: string;
  children?: React.ReactNode;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  textClassName?: string;
}

export function Button({
  label,
  children,
  leftIcon,
  rightIcon,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className,
  textClassName,
  ...rest
}: ButtonProps) {
  const colors = useThemeColors();
  const isDisabled = disabled || loading;

  const spinnerColor =
    variant === 'secondary' || variant === 'tonal'
      ? colors.foreground
      : variant === 'outline' || variant === 'ghost'
        ? colors.brandText
        : colors.brandForeground;

  const content = label ?? children;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      className={cn(buttonVariants({ variant, size, disabled: isDisabled }), className)}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator size="small" color={spinnerColor} />
      ) : leftIcon ? (
        <View>{leftIcon}</View>
      ) : null}
      {typeof content === 'string' || typeof content === 'number' ? (
        <RNText
          maxFontSizeMultiplier={1.3}
          className={cn(buttonTextVariants({ variant, size }), textClassName)}
        >
          {content}
        </RNText>
      ) : (
        content
      )}
      {!loading && rightIcon ? <View>{rightIcon}</View> : null}
    </Pressable>
  );
}
