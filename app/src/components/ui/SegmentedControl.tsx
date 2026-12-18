import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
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
  variant?: 'surface' | 'brand';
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
  const heightClass =
    size === 'sm' ? 'min-h-[40px]' : size === 'lg' ? 'min-h-[48px]' : 'min-h-[44px]';

  const items = options.map((opt) => {
    const selected = opt.value === value;
    const isBrand = variant === 'brand';
    const activeBg = isBrand
      ? opt.tone === 'danger'
        ? 'bg-danger'
        : 'bg-brand'
      : 'border border-brand-text/50 bg-surface';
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
          'flex-row items-center justify-center gap-1 rounded-lg py-1.5',
          scrollable ? 'px-3' : 'flex-1 px-2',
          selected ? activeBg : 'active:bg-surface-secondary',
          opt.disabled && 'opacity-40',
        )}
      >
        <Text
          variant="body-sm"
          tone={textTone}
          numberOfLines={1}
          className={cn(selected ? 'font-semibold' : 'font-normal')}
        >
          {opt.label}
        </Text>
        {opt.badge !== undefined ? (
          <View
            className={cn(
              'min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5',
              selected && isBrand
                ? 'bg-surface/20'
                : selected
                  ? 'bg-brand-subtle'
                  : 'bg-surface',
            )}
          >
            <Text
              variant="caption"
              tabular
              tone={selected && isBrand ? 'brand-foreground' : 'secondary'}
              className="text-[11px] font-semibold"
            >
              {opt.badge}
            </Text>
          </View>
        ) : null}
      </Pressable>
    );
  });

  if (scrollable) {
    return (
      <View
        accessibilityRole="tablist"
        className={cn(
          'rounded-xl border border-border bg-surface-secondary p-1',
          className,
        )}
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
      className={cn(
        'flex-row rounded-xl border border-border bg-surface-secondary p-1',
        className,
      )}
    >
      {items}
    </View>
  );
}
