import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { Text } from '@/components/ui';
import { useThemeColors } from '@/design-system';

export function ActionRow({
  icon: Icon,
  title,
  subtitle,
  value,
  onPress,
  color,
  unread,
}: {
  icon?: LucideIcon;
  title: string;
  subtitle?: string;
  value?: string;
  onPress: () => void;
  color?: string;
  unread?: boolean;
}) {
  const c = useThemeColors();
  const tone = color ?? c.moduleFinance;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-14 py-3 flex-row items-center gap-3 border-b border-border active:bg-surface-secondary"
    >
      {Icon && (
        <View
          className="w-10 h-10 rounded-xl items-center justify-center"
          style={{ backgroundColor: tone + '1f' }}
        >
          <Icon size={21} color={tone} />
        </View>
      )}
      <View className="flex-1 gap-1">
        <Text variant="body-strong">
          {unread ? (
            <Text tone="danger" accessibilityLabel="未读">
              ●{' '}
            </Text>
          ) : null}
          {title}
        </Text>
        {subtitle ? (
          <Text variant="body-sm" tone="secondary">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text tabular className="max-w-[48%] text-right font-semibold" variant="body-strong">
          {value}
        </Text>
      ) : null}
      <ChevronRight size={16} color={c.foregroundTertiary} />
    </Pressable>
  );
}
