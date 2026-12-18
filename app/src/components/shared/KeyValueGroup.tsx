import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';

export interface KeyValueItem {
  key?: string;
  label: string;
  value?: string | React.ReactNode;
  tabular?: boolean;
  tone?: 'default' | 'secondary' | 'brand' | 'danger' | 'success';
  onPress?: () => void;
  hideIfEmpty?: boolean;
}

export interface KeyValueGroupProps {
  items: readonly KeyValueItem[];
  divided?: boolean;
  className?: string;
}

/**
 * 详情页统一键值属性列表，替代各页面私有手写的 InfoRow。
 */
export function KeyValueGroup({ items, divided = false, className }: KeyValueGroupProps) {
  const colors = useThemeColors();

  const visible = items.filter((item) => {
    if (!item.hideIfEmpty) return true;
    return item.value !== undefined && item.value !== null && item.value !== '';
  });

  if (visible.length === 0) return null;

  return (
    <View className={cn(divided ? '' : 'gap-3', className)}>
      {visible.map((item, idx) => {
        const displayValue =
          item.value === undefined || item.value === null || item.value === '' ? '—' : item.value;

        const rowBody = (
          <View
            className={cn(
              'flex-row items-start justify-between gap-4',
              divided && 'py-2.5',
            )}
          >
            <Text variant="body-sm" tone="secondary">
              {item.label}
            </Text>
            <View className="min-w-0 flex-1 flex-row items-center justify-end gap-1">
              {typeof displayValue === 'string' || typeof displayValue === 'number' ? (
                <Text
                  variant="body-sm"
                  tabular={item.tabular}
                  tone={item.tone ?? 'default'}
                  className="text-right font-medium"
                >
                  {displayValue}
                </Text>
              ) : (
                displayValue
              )}
              {item.onPress ? <ChevronRight size={15} color={colors.foregroundTertiary} /> : null}
            </View>
          </View>
        );

        return (
          <React.Fragment key={item.key ?? `${item.label}-${idx}`}>
            {divided && idx > 0 ? <Separator /> : null}
            {item.onPress ? (
              <Pressable
                onPress={item.onPress}
                accessibilityRole="button"
                className="active:opacity-70"
              >
                {rowBody}
              </Pressable>
            ) : (
              rowBody
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
}
