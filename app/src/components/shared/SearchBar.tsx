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
  className?: string;
}

export function SearchBar({
  value,
  onChangeText,
  placeholder = '搜索...',
  onSubmit,
  className,
}: SearchBarProps) {
  const colors = useThemeColors();

  return (
    <View
      className={cn(
        'min-h-[44px] flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3',
        className,
      )}
    >
      <Search size={18} color={colors.foregroundTertiary} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.foregroundTertiary}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        className="flex-1 py-2 text-body text-foreground"
      />
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="清空搜索内容"
          className="p-1"
        >
          <X size={16} color={colors.foregroundSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}
