import React from 'react';
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Text } from '@/components/ui';
import { BottomSheetModal } from './BottomSheetModal';
import { toggleMultiFilterValue } from './filterUtils';

export interface FilterSheetOption<T extends string | number = string> {
  value: T;
  label: string;
  count?: number;
  disabled?: boolean;
}

interface FilterOptionGroupBaseProps<T extends string | number = string> {
  title?: string;
  options: readonly FilterSheetOption<T>[];
  columns?: 2 | 3;
  className?: string;
}

export interface SingleFilterOptionGroupProps<T extends string | number = string>
  extends FilterOptionGroupBaseProps<T> {
  multiple?: false;
  value: T;
  onChange: (value: T) => void;
}

export interface MultiFilterOptionGroupProps<T extends string | number = string>
  extends FilterOptionGroupBaseProps<T> {
  multiple: true;
  value: readonly T[];
  onChange: (values: T[]) => void;
}

export type FilterOptionGroupProps<T extends string | number = string> =
  | SingleFilterOptionGroupProps<T>
  | MultiFilterOptionGroupProps<T>;

/**
 * 筛选抽屉内通用的 2/3 列无边框柔和选项网格（支持单选与多选）。
 */
export function FilterOptionGroup<T extends string | number = string>(
  props: FilterOptionGroupProps<T>,
) {
  const { title, options, columns = 2, className } = props;
  const colors = useThemeColors();
  const isMultiple = props.multiple === true;

  const handlePress = (optValue: T) => {
    if (isMultiple) {
      props.onChange(toggleMultiFilterValue(props.value, optValue));
    } else {
      props.onChange(optValue);
    }
  };

  return (
    <View className={cn('gap-2.5', className)}>
      {title ? (
        <Text variant="caption" tone="secondary" className="font-semibold">
          {title}
        </Text>
      ) : null}

      <View className="flex-row flex-wrap gap-2.5">
        {options.map((opt) => {
          const active = isMultiple ? props.value.includes(opt.value) : props.value === opt.value;
          const tileWidth = columns === 3 ? 'w-[31%]' : 'w-[48%]';

          return (
            <Pressable
              key={String(opt.value) || '__all__'}
              disabled={opt.disabled}
              onPress={() => handlePress(opt.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled: Boolean(opt.disabled) }}
              className={cn(
                'min-h-[44px] flex-row items-center rounded-xl px-3.5 py-2.5',
                columns === 3 ? 'justify-center gap-1' : 'justify-between gap-2',
                tileWidth,
                active ? 'bg-brand-subtle' : 'bg-surface-secondary',
                opt.disabled ? 'opacity-40' : 'active:opacity-80',
              )}
            >
              <View className="min-w-0 flex-row items-center gap-1">
                <Text
                  variant="body-sm"
                  tone={active ? 'brand' : 'default'}
                  numberOfLines={1}
                  className={cn('shrink', active && 'font-semibold')}
                >
                  {opt.label}
                </Text>
                {opt.count !== undefined ? (
                  <Text
                    variant="caption"
                    tabular
                    tone={active ? 'brand' : 'tertiary'}
                    className={cn(active && 'font-semibold')}
                  >
                    {opt.count}
                  </Text>
                ) : null}
              </View>
              {columns === 2 && active ? <Check size={16} color={colors.brandText} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export interface FilterSheetProps {
  visible: boolean;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  onReset?: () => void;
  resetLabel?: string;
  resetDisabled?: boolean;
  onApply?: () => void;
  applyLabel?: string;
  resultCount?: number;
  scrollable?: boolean;
  className?: string;
}

/**
 * 方向 2 统一多维筛选抽屉：
 * 复用圆润无框 BottomSheetModal，按需承接「重置 + 查看结果」全圆角胶囊底栏。
 */
export function FilterSheet({
  visible,
  title = '筛选条件',
  subtitle,
  onClose,
  children,
  onReset,
  resetLabel = '重置',
  resetDisabled = false,
  onApply,
  applyLabel = '查看结果',
  resultCount,
  scrollable = true,
  className,
}: FilterSheetProps) {
  const hasFooter = Boolean(onReset || onApply);
  const resolvedApplyLabel =
    resultCount !== undefined ? `${applyLabel} (${resultCount})` : applyLabel;

  return (
    <BottomSheetModal
      visible={visible}
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      scrollable={scrollable}
      className={className}
      footer={
        hasFooter ? (
          <View className="flex-row gap-3">
            {onReset ? (
              <Button
                label={resetLabel}
                variant="tonal"
                size="sm"
                disabled={resetDisabled}
                onPress={onReset}
                className="flex-1 rounded-full"
              />
            ) : null}
            {onApply ? (
              <Button
                label={resolvedApplyLabel}
                variant="primary"
                size="sm"
                onPress={onApply}
                className={cn('rounded-full', onReset ? 'flex-[1.6]' : 'flex-1')}
              />
            ) : null}
          </View>
        ) : undefined
      }
    >
      <View className="gap-4 pb-2">{children}</View>
    </BottomSheetModal>
  );
}
