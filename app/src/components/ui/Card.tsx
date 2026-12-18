import React from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from './cn';

export interface CardProps extends ViewProps {
  /** 默认纯白分组面；muted 为浅暖灰辅助面 */
  muted?: boolean;
  /** flat(默认): 浅色无外边框 + 深色极细描边；outlined: 显式边框 */
  variant?: 'flat' | 'outlined';
  /** 内边距预设 */
  padding?: 'none' | 'sm' | 'md';
}

const PADDING_CLASS: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
};

export function Card({
  children,
  muted = false,
  variant = 'flat',
  padding = 'md',
  className,
  ...rest
}: CardProps) {
  return (
    <View
      className={cn(
        'rounded-2xl',
        PADDING_CLASS[padding],
        muted ? 'bg-surface-secondary' : 'bg-surface',
        variant === 'outlined' ? 'border border-border' : 'dark:border dark:border-border/60',
        className,
      )}
      {...rest}
    >
      {children}
    </View>
  );
}
