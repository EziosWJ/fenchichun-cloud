import React from 'react';
import { View } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn, Text } from '@/components/ui';

const badgeVariants = cva('flex-row items-center gap-1 self-start rounded-full border px-2.5 py-0.5', {
  variants: {
    tone: {
      brand: 'border-brand-text/40 bg-brand-subtle',
      success: 'border-success-border bg-success-subtle',
      warning: 'border-warning-border bg-warning-subtle',
      danger: 'border-danger-border bg-danger-subtle',
      info: 'border-info-border bg-info-subtle',
      offline: 'border-offline-border bg-offline-subtle',
      neutral: 'border-border bg-surface-secondary',
    },
  },
  defaultVariants: {
    tone: 'neutral',
  },
});

const badgeTextVariants = cva('font-medium', {
  variants: {
    tone: {
      brand: 'text-brand-text',
      success: 'text-success-foreground',
      warning: 'text-warning-foreground',
      danger: 'text-danger-foreground',
      info: 'text-info-foreground',
      offline: 'text-offline-foreground',
      neutral: 'text-foreground-secondary',
    },
  },
  defaultVariants: {
    tone: 'neutral',
  },
});

export interface StatusBadgeProps extends VariantProps<typeof badgeVariants> {
  label: string;
  icon?: React.ReactNode;
  className?: string;
}

export function StatusBadge({ label, tone = 'neutral', icon, className }: StatusBadgeProps) {
  return (
    <View className={cn(badgeVariants({ tone }), className)}>
      {icon}
      <Text variant="caption" maxFontSizeMultiplier={1.3} className={badgeTextVariants({ tone })}>
        {label}
      </Text>
    </View>
  );
}
