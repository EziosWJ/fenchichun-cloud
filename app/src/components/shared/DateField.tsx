import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Calendar, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import { DatePickerModal } from './DatePickerModal';

export interface DateFieldProps {
  value: string;
  onChange: (date: string) => void;
  placeholder?: string;
  title?: string;
  minDate?: string;
  maxDate?: string;
  clearable?: boolean;
  disabled?: boolean;
  error?: string;
  className?: string;
}

export function DateField({
  value,
  onChange,
  placeholder = '请选择日期',
  title = '选择日期',
  minDate,
  maxDate,
  clearable = false,
  disabled = false,
  error,
  className,
}: DateFieldProps) {
  const colors = useThemeColors();
  const [open, setOpen] = useState(false);

  const hasValue = Boolean(value);

  return (
    <>
      <Pressable
        disabled={disabled}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ disabled }}
        className={cn(
          'min-h-[50px] flex-row items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5',
          disabled
            ? 'border-disabled-border bg-disabled'
            : error
              ? 'border-danger bg-surface'
              : 'border-border bg-surface active:bg-surface-secondary',
          className,
        )}
      >
        <Text
          variant="body"
          tabular={hasValue}
          tone={disabled ? 'tertiary' : hasValue ? 'default' : 'tertiary'}
          numberOfLines={1}
          className="flex-1"
        >
          {hasValue ? value : placeholder}
        </Text>

        <View className="flex-row items-center gap-1.5">
          {clearable && hasValue && !disabled ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="清空日期"
              className="p-1"
            >
              <X size={16} color={colors.foregroundSecondary} />
            </Pressable>
          ) : null}
          <Calendar
            size={18}
            color={disabled ? colors.disabledForeground : colors.foregroundTertiary}
          />
        </View>
      </Pressable>

      <DatePickerModal
        visible={open}
        title={title}
        value={value}
        minDate={minDate}
        maxDate={maxDate}
        onSelect={onChange}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
