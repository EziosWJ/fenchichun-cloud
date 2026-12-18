import React from 'react';
import {
  Pressable,
  TextInput,
  View,
  type LayoutChangeEvent,
  type TextInputProps,
} from 'react-native';
import { ChevronRight, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import { StatusBadge, type StatusBadgeProps } from './StatusBadge';

export interface FormRowProps {
  label: string;
  required?: boolean;
  value?: string;
  placeholder?: string;
  badge?: { label: string; tone?: StatusBadgeProps['tone'] };
  /** 紧贴行下的辅助区域（如合同暖铜进度条） */
  extra?: React.ReactNode;
  error?: string;
  disabled?: boolean;
  tabular?: boolean;
  onPress?: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  className?: string;
}

/**
 * 方向 2 无灰框纯白表单交互行：
 * 放入无外边框 SectionCard 中，左柔和标签 + 右对齐深色值与轻箭头，
 * 彻底告别传统灰矩形框堆叠感。
 */
export function FormRow({
  label,
  required = false,
  value,
  placeholder = '请选择',
  badge,
  extra,
  error,
  disabled = false,
  tabular = false,
  onPress,
  onLayout,
  className,
}: FormRowProps) {
  const colors = useThemeColors();
  const hasValue = Boolean(value);

  const body = (
    <View onLayout={onLayout} className={cn('gap-2 px-4 py-3.5', className)}>
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-row items-center gap-0.5">
          <Text variant="body-sm" tone="secondary">
            {label}
          </Text>
          {required ? (
            <Text variant="body-sm" tone="danger" accessibilityLabel="必填">
              *
            </Text>
          ) : null}
        </View>

        <View className="min-w-0 flex-1 flex-row items-center justify-end gap-1.5">
          <Text
            variant="body-sm"
            tabular={tabular}
            tone={disabled ? 'disabled' : hasValue ? 'default' : 'tertiary'}
            numberOfLines={1}
            className={cn('flex-shrink text-right', hasValue && 'font-medium')}
          >
            {hasValue ? value : placeholder}
          </Text>
          {badge ? <StatusBadge label={badge.label} tone={badge.tone ?? 'neutral'} /> : null}
          {onPress ? (
            <ChevronRight
              size={16}
              color={disabled ? colors.disabledForeground : colors.foregroundTertiary}
            />
          ) : null}
        </View>
      </View>

      {extra}

      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );

  if (!onPress) return body;

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      className={cn(disabled ? 'opacity-50' : 'active:bg-surface-secondary')}
    >
      {body}
    </Pressable>
  );
}

export interface FormInputRowProps extends Omit<TextInputProps, 'onLayout'> {
  label: string;
  required?: boolean;
  error?: string;
  clearable?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
  containerClassName?: string;
}

/**
 * 方向 2 无灰框纯白书写行：
 * 标签与输入直接落在纯白分组卡上，无额外灰矩形外壳，适合事由、备注、姓名、电话等文本填写。
 */
export function FormInputRow({
  label,
  required = false,
  error,
  clearable = true,
  value,
  onChangeText,
  onLayout,
  containerClassName,
  className,
  ...rest
}: FormInputRowProps) {
  const colors = useThemeColors();
  const showClear = clearable && typeof value === 'string' && value.length > 0 && rest.editable !== false;

  return (
    <View onLayout={onLayout} className={cn('gap-1 px-4 py-3.5', containerClassName)}>
      <View className="flex-row items-center gap-0.5">
        <Text variant="caption" tone="secondary">
          {label}
        </Text>
        {required ? (
          <Text variant="caption" tone="danger" accessibilityLabel="必填">
            *
          </Text>
        ) : null}
      </View>

      <View className="flex-row items-center gap-2">
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholderTextColor={colors.foregroundTertiary}
          className={cn('min-h-[36px] flex-1 py-1 text-body text-foreground', className)}
          {...rest}
        />
        {showClear ? (
          <Pressable
            onPress={() => onChangeText?.('')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="清空输入"
            className="p-1"
          >
            <X size={16} color={colors.foregroundTertiary} />
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
