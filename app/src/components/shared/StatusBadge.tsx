import React from 'react';
import { View } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

const badgeVariants = cva('flex-row items-center gap-1.5 self-start rounded-full px-2.5 py-0.5', {
  variants: {
    tone: {
      brand: 'bg-brand-subtle',
      success: 'bg-success-subtle',
      warning: 'bg-warning-subtle',
      danger: 'bg-danger-subtle',
      info: 'bg-info-subtle',
      offline: 'bg-offline-subtle',
      neutral: 'bg-surface-secondary',
    },
    variant: {
      soft: '',
      outline: 'border',
      frosted: 'bg-brand-foreground/15',
    },
  },
  compoundVariants: [
    { variant: 'outline', tone: 'brand', className: 'border-brand-text/40' },
    { variant: 'outline', tone: 'success', className: 'border-success-border' },
    { variant: 'outline', tone: 'warning', className: 'border-warning-border' },
    { variant: 'outline', tone: 'danger', className: 'border-danger-border' },
    { variant: 'outline', tone: 'info', className: 'border-info-border' },
    { variant: 'outline', tone: 'offline', className: 'border-offline-border' },
    { variant: 'outline', tone: 'neutral', className: 'border-border' },
  ],
  defaultVariants: {
    tone: 'neutral',
    variant: 'soft',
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

export function StatusBadge({
  label,
  tone = 'neutral',
  variant = 'soft',
  icon,
  className,
}: StatusBadgeProps) {
  const colors = useThemeColors();
  const isFrosted = variant === 'frosted';

  const frostedDotColor =
    tone === 'danger'
      ? colors.dangerForeground
      : tone === 'success'
        ? colors.success
        : tone === 'warning'
          ? colors.champagne
          : colors.champagne;

  return (
    <View className={cn(badgeVariants({ tone, variant }), isFrosted && 'bg-brand-foreground/15', className)}>
      {icon}
      {isFrosted && !icon ? (
        <View className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: frostedDotColor }} />
      ) : null}
      <Text
        variant="caption"
        maxFontSizeMultiplier={1.3}
        className={isFrosted ? 'font-medium' : badgeTextVariants({ tone })}
        style={isFrosted ? { color: colors.onNavy } : undefined}
      >
        {label}
      </Text>
    </View>
  );
}
