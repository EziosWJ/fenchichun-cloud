import React from 'react';
import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './cn';

const textVariants = cva('', {
  variants: {
    variant: {
      caption: 'text-caption',
      'body-sm': 'text-body-sm',
      body: 'text-body',
      'body-strong': 'text-body-strong',
      'title-sm': 'text-title-sm',
      title: 'text-title',
      'title-lg': 'text-title-lg',
      display: 'text-display',
    },
    tone: {
      default: 'text-foreground',
      secondary: 'text-foreground-secondary',
      tertiary: 'text-foreground-tertiary',
      brand: 'text-brand-text',
      'brand-foreground': 'text-brand-foreground',
      success: 'text-success-foreground',
      warning: 'text-warning-foreground',
      danger: 'text-danger-foreground',
      info: 'text-info-foreground',
      offline: 'text-offline-foreground',
      disabled: 'text-disabled-foreground',
      paper: 'text-paper-foreground',
    },
  },
  defaultVariants: {
    variant: 'body',
    tone: 'default',
  },
});

export interface TextProps extends RNTextProps, VariantProps<typeof textVariants> {
  /** 业务数字（重量、水分、金额等）开启等宽数字对齐 */
  tabular?: boolean;
}

export function Text({
  variant = 'body',
  tone = 'default',
  tabular = false,
  maxFontSizeMultiplier = 1.8,
  className,
  ...rest
}: TextProps) {
  return (
    <RNText
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      className={cn(textVariants({ variant, tone }), tabular && 'tabular-nums', className)}
      {...rest}
    />
  );
}
