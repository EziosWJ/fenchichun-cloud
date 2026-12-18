import React, { useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import { resolveInitialSectionExpanded } from './formUtils';

export interface FormSectionProps {
  title: string;
  /** 支持折叠（如末尾「补充信息」超过 3 个选填项时默认折叠） */
  collapsible?: boolean;
  /** 折叠分组的默认展开态，默认 false */
  defaultExpanded?: boolean;
  /** 已有填值时自动初始展开 */
  hasValue?: boolean;
  /** 组内任一字段存在校验错误时自动展开 */
  hasError?: boolean;
  /** 折叠态右侧简短提示（如“选填”或“已填 2 项”） */
  collapsedHint?: string;
  onLayout?: (event: LayoutChangeEvent) => void;
  children: React.ReactNode;
  className?: string;
}

/**
 * 表单方案 A 分组容器：无外边框纯白大圆角卡片（深色模式极细描边），
 * 内置低频选填分组折叠与错误自动展开能力。
 */
export function FormSection({
  title,
  collapsible = false,
  defaultExpanded = false,
  hasValue = false,
  hasError = false,
  collapsedHint,
  onLayout,
  children,
  className,
}: FormSectionProps) {
  const colors = useThemeColors();
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);

  const defaultOpen = resolveInitialSectionExpanded({
    collapsible,
    defaultExpanded,
    hasValue,
    hasError,
  });
  const expanded = !collapsible || hasError || (userExpanded ?? defaultOpen);

  return (
    <View
      onLayout={onLayout}
      className={cn(
        'overflow-hidden rounded-2xl bg-surface dark:border dark:border-border/60',
        className,
      )}
    >
      {collapsible ? (
        <Pressable
          onPress={() => setUserExpanded(!expanded)}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          className="min-h-[52px] flex-row items-center justify-between gap-2 px-4 py-3 active:bg-surface-secondary"
        >
          <Text variant="body-strong" className="flex-1 font-semibold">
            {title}
          </Text>
          {!expanded && collapsedHint ? (
            <Text variant="caption" tone="tertiary">
              {collapsedHint}
            </Text>
          ) : null}
          {expanded ? (
            <ChevronUp size={18} color={colors.foregroundSecondary} />
          ) : (
            <ChevronDown size={18} color={colors.foregroundSecondary} />
          )}
        </Pressable>
      ) : (
        <View className="px-4 pt-4 pb-1">
          <Text variant="body-strong" className="font-semibold">
            {title}
          </Text>
        </View>
      )}

      {expanded ? (
        <View className={cn('gap-4 px-4 pb-4', collapsible ? 'pt-1' : 'pt-3')}>{children}</View>
      ) : null}
    </View>
  );
}
