import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useTheme } from '@/design-system';
import { Button, cn, Text } from '@/components/ui';
import { BottomSheetModal } from './BottomSheetModal';
import { formatDateISO, getDateShortcuts, isDateInRange } from './periodUtils';

export interface DatePickerModalProps {
  visible: boolean;
  title?: string;
  value: string;
  minDate?: string;
  maxDate?: string;
  onSelect: (date: string) => void;
  onClose: () => void;
}

const WEEKDAY_HEADERS = ['日', '一', '二', '三', '四', '五', '六'];

function parseYearMonth(value: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    if (year >= 1970 && month >= 0 && month <= 11) {
      return { year, month };
    }
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function CalendarContent({
  value,
  minDate,
  maxDate,
  onSelect,
  onClose,
}: Omit<DatePickerModalProps, 'visible' | 'title'>) {
  const { colors, isDark } = useTheme();
  const [{ year, month }, setCursor] = useState(() => parseYearMonth(value));
  const today = useMemo(() => formatDateISO(new Date()), []);
  const shortcuts = useMemo(
    () => getDateShortcuts(new Date(), { minDate, maxDate }),
    [minDate, maxDate],
  );

  const cells = useMemo(() => {
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const list: ({ key: string; day: number; date: string } | null)[] = [];
    for (let i = 0; i < firstWeekday; i++) {
      list.push(null);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const date = formatDateISO(new Date(year, month, d));
      list.push({ key: date, day: d, date });
    }
    while (list.length % 7 !== 0) {
      list.push(null);
    }
    return list;
  }, [year, month]);

  const shiftMonth = (delta: number) => {
    setCursor((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  return (
    <>
      <View className="mb-3 flex-row items-center gap-2">
        {shortcuts.map((item) => {
          const active = value === item.date;
          return (
            <Pressable
              key={item.key}
              disabled={item.disabled}
              onPress={() => {
                onSelect(item.date);
                onClose();
              }}
              accessibilityRole="button"
              accessibilityLabel={`${item.label}（${item.date}）`}
              accessibilityState={{ selected: active, disabled: item.disabled }}
              className={cn(
                'min-h-[34px] flex-1 items-center justify-center rounded-full px-3 py-1.5',
                active ? 'bg-brand-subtle' : 'bg-surface-secondary',
                item.disabled ? 'opacity-35' : 'active:opacity-75',
              )}
            >
              <Text
                variant="caption"
                tone={active ? 'brand' : 'secondary'}
                className={cn(active ? 'font-semibold' : 'font-medium')}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View className="mb-3 flex-row items-center justify-between">
        <Pressable
          onPress={() => shiftMonth(-1)}
          accessibilityRole="button"
          accessibilityLabel="上个月"
          hitSlop={6}
          className="h-9 w-9 items-center justify-center rounded-full bg-surface-secondary/70 active:opacity-75"
        >
          <ChevronLeft size={18} color={colors.foreground} />
        </Pressable>
        <Text variant="title-sm" tabular className="font-semibold">
          {year}年{month + 1}月
        </Text>
        <Pressable
          onPress={() => shiftMonth(1)}
          accessibilityRole="button"
          accessibilityLabel="下个月"
          hitSlop={6}
          className="h-9 w-9 items-center justify-center rounded-full bg-surface-secondary/70 active:opacity-75"
        >
          <ChevronRight size={18} color={colors.foreground} />
        </Pressable>
      </View>

      <View className="mb-2 flex-row">
        {WEEKDAY_HEADERS.map((label) => (
          <View key={label} className="flex-1 items-center py-1">
            <Text variant="caption" tone="tertiary" className="font-medium">
              {label}
            </Text>
          </View>
        ))}
      </View>

      <View className="flex-row flex-wrap">
        {cells.map((cell, idx) => {
          if (!cell) {
            return <View key={`empty-${idx}`} className="h-11 w-[14.2857%]" />;
          }
          const isSelected = cell.date === value;
          const isToday = cell.date === today;
          const disabled = !isDateInRange(cell.date, minDate, maxDate);

          return (
            <View key={cell.key} className="h-11 w-[14.2857%] items-center justify-center p-0.5">
              <Pressable
                disabled={disabled}
                onPress={() => {
                  onSelect(cell.date);
                  onClose();
                }}
                accessibilityRole="button"
                accessibilityLabel={cell.date}
                accessibilityState={{ selected: isSelected, disabled }}
                className={cn(
                  'h-10 w-10 items-center justify-center rounded-full',
                  !isSelected && isToday && 'border-[1.5px] bg-brand-subtle/40',
                  !isSelected && !disabled && 'active:bg-surface-secondary',
                  disabled && 'opacity-30',
                )}
                style={
                  isSelected
                    ? { backgroundColor: isDark ? colors.brand : colors.navy }
                    : isToday
                      ? { borderColor: isDark ? colors.champagne : colors.moduleSettlement }
                      : undefined
                }
              >
                <Text
                  variant="body-sm"
                  tabular
                  tone={isSelected ? 'brand-foreground' : isToday ? 'brand' : 'default'}
                  className={cn((isSelected || isToday) && 'font-semibold')}
                  style={isSelected ? { color: colors.onNavy } : undefined}
                >
                  {cell.day}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </>
  );
}

export function DatePickerModal({
  visible,
  title = '选择日期',
  value,
  minDate,
  maxDate,
  onSelect,
  onClose,
}: DatePickerModalProps) {
  return (
    <BottomSheetModal
      visible={visible}
      title={title}
      onClose={onClose}
      scrollable={false}
      footer={
        <Button
          label="取消"
          variant="tonal"
          size="sm"
          onPress={onClose}
          className="rounded-full"
        />
      }
    >
      {visible ? (
        <CalendarContent
          value={value}
          minDate={minDate}
          maxDate={maxDate}
          onSelect={onSelect}
          onClose={onClose}
        />
      ) : null}
    </BottomSheetModal>
  );
}
