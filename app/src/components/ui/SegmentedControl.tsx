import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useThemeColors } from '@/design-system';
import { cn } from './cn';
import { Text } from './Text';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  badge?: number | string;
  disabled?: boolean;
  tone?: 'brand' | 'danger';
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** surface(默认浅底纯白浮影滑块) / brand(实心主色滑块) / navy(深藏青顶栏毛玻璃滑块) */
  variant?: 'surface' | 'brand' | 'navy';
  scrollable?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  variant = 'surface',
  scrollable = false,
  size = 'md',
  className,
}: SegmentedControlProps<T>) {
  const colors = useThemeColors();
  const isNavy = variant === 'navy';
  const isBrand = variant === 'brand';

  const heightClass =
    size === 'sm' ? 'min-h-[36px]' : size === 'lg' ? 'min-h-[46px]' : 'min-h-[40px]';

  const items = options.map((opt) => {
    const selected = opt.value === value;
    const activeBg = isNavy
      ? 'bg-brand-foreground/20'
      : isBrand
        ? opt.tone === 'danger'
          ? 'bg-danger'
          : 'bg-brand'
        : 'bg-surface shadow-sm dark:border dark:border-border/60 dark:shadow-none';

    const textTone = selected
      ? isBrand
        ? 'brand-foreground'
        : opt.tone === 'danger'
          ? 'danger'
          : 'brand'
      : 'secondary';

    return (
      <Pressable
        key={opt.value}
        disabled={opt.disabled}
        onPress={() => onChange(opt.value)}
        accessibilityRole="tab"
        accessibilityState={{ selected, disabled: Boolean(opt.disabled) }}
        className={cn(
          heightClass,
          'flex-row items-center justify-center gap-1 rounded-full py-1.5',
          scrollable ? 'px-3.5' : 'flex-1 px-2.5',
          selected
            ? activeBg
            : isNavy
              ? 'active:bg-brand-foreground/10'
              : 'active:opacity-70',
          opt.disabled && 'opacity-40',
        )}
      >
        <Text
          variant="body-sm"
          tone={isNavy ? undefined : textTone}
          numberOfLines={1}
          maxFontSizeMultiplier={1.25}
          className={cn(selected ? 'font-semibold' : 'font-normal')}
          style={
            isNavy
              ? {
                  color: selected
                    ? opt.tone === 'danger'
                      ? colors.dangerBorder
                      : colors.onNavy
                    : colors.onNavySecondary,
                }
              : undefined
          }
        >
          {opt.label}
        </Text>
        {opt.badge !== undefined ? (
          <View
            className={cn(
              'min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5',
              isNavy
                ? 'bg-brand-foreground/15'
                : selected && isBrand
                  ? 'bg-surface/20'
                  : selected
                    ? 'bg-brand-subtle'
                    : 'bg-surface/80',
            )}
          >
            <Text
              variant="caption"
              tabular
              tone={isNavy ? undefined : selected && isBrand ? 'brand-foreground' : 'secondary'}
              className="text-[11px] font-semibold"
              style={
                isNavy
                  ? { color: selected ? colors.champagne : colors.onNavySecondary }
                  : undefined
              }
            >
              {opt.badge}
            </Text>
          </View>
        ) : null}
      </Pressable>
    );
  });

  const trackClass = isNavy ? 'bg-brand-foreground/15' : 'bg-surface-secondary';

  if (scrollable) {
    return (
      <View
        accessibilityRole="tablist"
        className={cn('rounded-full p-1', trackClass, className)}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="flex-row gap-1"
        >
          {items}
        </ScrollView>
      </View>
    );
  }

  return (
    <View
      accessibilityRole="tablist"
      className={cn('flex-row gap-1 rounded-full p-1', trackClass, className)}
    >
      {items}
    </View>
  );
}
