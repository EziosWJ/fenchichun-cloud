import React from 'react';
import { Pressable, View } from 'react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface OutboundTabItem<K extends string> {
  key: K;
  label: string;
  icon: React.ComponentType<{ size?: number; color?: string }>;
}

export interface OutboundTabBarProps<K extends string> {
  items: readonly OutboundTabItem<K>[];
  activeKey: K;
  onChange: (key: K) => void;
}

export function OutboundTabBar<K extends string>({
  items,
  activeKey,
  onChange,
}: OutboundTabBarProps<K>) {
  const colors = useThemeColors();

  return (
    <View className="flex-row items-center gap-2">
      {items.map((item) => {
        const selected = item.key === activeKey;
        const Icon = item.icon;
        return (
          <Pressable
            key={item.key}
            onPress={() => onChange(item.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            className={cn(
              'min-h-[44px] flex-1 flex-row items-center justify-center gap-1.5 rounded-xl px-3',
              selected ? 'bg-brand-subtle' : 'active:bg-surface-secondary',
            )}
          >
            <Icon
              size={18}
              color={selected ? colors.brandText : colors.foregroundSecondary}
            />
            <Text
              variant="body-sm"
              tone={selected ? 'brand' : 'secondary'}
              maxFontSizeMultiplier={1.3}
              numberOfLines={1}
              className={cn(selected && 'font-semibold')}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
