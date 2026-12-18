import React from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Search, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn } from '@/components/ui';

export interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  /** surface(默认): 暖灰画布纯白胶囊；filled: 卡片/抽屉浅灰槽；navy: 深藏青顶栏毛玻璃胶囊 */
  appearance?: 'surface' | 'filled' | 'navy';
  className?: string;
}

export function SearchBar({
  value,
  onChangeText,
  placeholder = '搜索...',
  onSubmit,
  appearance = 'surface',
  className,
}: SearchBarProps) {
  const colors = useThemeColors();
  const isNavy = appearance === 'navy';

  return (
    <View
      className={cn(
        'min-h-[42px] flex-row items-center gap-2 rounded-full px-3.5',
        isNavy
          ? 'bg-brand-foreground/15'
          : appearance === 'filled'
            ? 'rounded-xl bg-surface-secondary'
            : 'bg-surface shadow-sm dark:border dark:border-border/60',
        className,
      )}
    >
      <Search size={17} color={isNavy ? colors.onNavySecondary : colors.foregroundTertiary} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={isNavy ? colors.onNavySecondary : colors.foregroundTertiary}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        className={cn('flex-1 py-2 text-body-sm', !isNavy && 'text-foreground')}
        style={isNavy ? { color: colors.onNavy } : undefined}
      />
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="清空搜索内容"
          className="p-1"
        >
          <X size={16} color={isNavy ? colors.onNavySecondary : colors.foregroundSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}
