import React, { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { Calendar } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, SegmentedControl, Text, type SegmentedOption } from '@/components/ui';
import { DateField } from './DateField';
import {
  normalizeDateRange,
  resolvePeriodRange,
  type DateRangeValue,
  type PeriodPreset,
} from './periodUtils';

const PRESET_LABELS: Record<PeriodPreset, string> = {
  today: '今天',
  week: '本周',
  month: '本月',
  custom: '自定义',
};

const DEFAULT_PRESETS: readonly PeriodPreset[] = ['today', 'week', 'month', 'custom'];

export interface PeriodBarValue extends DateRangeValue {
  preset: PeriodPreset;
}

export interface PeriodBarProps {
  preset: PeriodPreset;
  startDate: string;
  endDate: string;
  onChange: (next: PeriodBarValue) => void;
  /** navy(深藏青顶栏毛玻璃态) / default(浅底白浮影滑块态) */
  tone?: 'navy' | 'default';
  presets?: readonly PeriodPreset[];
  minDate?: string;
  maxDate?: string;
  className?: string;
}

/**
 * 常用时段切换条（今天 / 本周 / 本月 / 自定义）+ 自定义起止日期入口。
 */
export function PeriodBar({
  preset,
  startDate,
  endDate,
  onChange,
  tone = 'default',
  presets = DEFAULT_PRESETS,
  minDate,
  maxDate,
  className,
}: PeriodBarProps) {
  const colors = useThemeColors();
  const isNavy = tone === 'navy';

  const options = useMemo<SegmentedOption<PeriodPreset>[]>(
    () => presets.map((item) => ({ value: item, label: PRESET_LABELS[item] })),
    [presets],
  );

  const handlePresetChange = (nextPreset: PeriodPreset) => {
    if (nextPreset === 'custom') {
      onChange({ preset: 'custom', startDate, endDate });
      return;
    }
    const range = resolvePeriodRange(nextPreset);
    onChange({ preset: nextPreset, ...range });
  };

  const handleStartChange = (nextStart: string) => {
    const normalized = normalizeDateRange(nextStart, endDate);
    onChange({ preset: 'custom', ...normalized });
  };

  const handleEndChange = (nextEnd: string) => {
    const normalized = normalizeDateRange(startDate, nextEnd);
    onChange({ preset: 'custom', ...normalized });
  };

  const triggerClass = isNavy
    ? 'min-h-[40px] flex-1 flex-row items-center justify-between gap-2 rounded-xl bg-brand-foreground/15 px-3 py-2 active:opacity-80'
    : 'min-h-[40px] flex-1 flex-row items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 shadow-sm active:opacity-80 dark:border dark:border-border/60 dark:shadow-none';

  return (
    <View className={cn('gap-2.5', className)}>
      <SegmentedControl
        options={options}
        value={preset}
        onChange={handlePresetChange}
        variant={isNavy ? 'navy' : 'surface'}
        size="sm"
      />

      {preset === 'custom' ? (
        <View className="flex-row items-center gap-2">
          <DateField
            title="选择开始日期"
            value={startDate}
            minDate={minDate}
            maxDate={maxDate}
            onChange={handleStartChange}
            renderTrigger={({ open, displayValue, hasValue }) => (
              <Pressable
                onPress={open}
                accessibilityRole="button"
                accessibilityLabel="选择开始日期"
                className={triggerClass}
              >
                <Text
                  variant="body-sm"
                  tabular={hasValue}
                  tone={isNavy ? undefined : hasValue ? 'default' : 'tertiary'}
                  numberOfLines={1}
                  className={cn('flex-1', hasValue && 'font-medium')}
                  style={
                    isNavy
                      ? { color: hasValue ? colors.onNavy : colors.onNavySecondary }
                      : undefined
                  }
                >
                  {hasValue ? displayValue : '开始日期'}
                </Text>
                <Calendar
                  size={15}
                  color={isNavy ? colors.onNavySecondary : colors.foregroundTertiary}
                />
              </Pressable>
            )}
          />

          <Text
            variant="caption"
            tone={isNavy ? undefined : 'tertiary'}
            style={isNavy ? { color: colors.onNavySecondary } : undefined}
          >
            至
          </Text>

          <DateField
            title="选择结束日期"
            value={endDate}
            minDate={minDate}
            maxDate={maxDate}
            onChange={handleEndChange}
            renderTrigger={({ open, displayValue, hasValue }) => (
              <Pressable
                onPress={open}
                accessibilityRole="button"
                accessibilityLabel="选择结束日期"
                className={triggerClass}
              >
                <Text
                  variant="body-sm"
                  tabular={hasValue}
                  tone={isNavy ? undefined : hasValue ? 'default' : 'tertiary'}
                  numberOfLines={1}
                  className={cn('flex-1', hasValue && 'font-medium')}
                  style={
                    isNavy
                      ? { color: hasValue ? colors.onNavy : colors.onNavySecondary }
                      : undefined
                  }
                >
                  {hasValue ? displayValue : '结束日期'}
                </Text>
                <Calendar
                  size={15}
                  color={isNavy ? colors.onNavySecondary : colors.foregroundTertiary}
                />
              </Pressable>
            )}
          />
        </View>
      ) : null}
    </View>
  );
}
