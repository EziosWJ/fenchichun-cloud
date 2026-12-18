import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronDown, SlidersHorizontal } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface FilterChipOption<T extends string = string> {
  value: T;
  label: string;
  count?: number;
}

export interface FilterBarProps<T extends string = string> {
  /** 3~4 个高频主 Tab（不再铺满 8 个截断椭圆胶囊） */
  options: readonly FilterChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** navy(默认，配合深藏青列表顶栏 + 香槟金短指示条) / default(浅底极简文字 Tab) */
  tone?: 'navy' | 'default';
  /** 右侧筛选抽屉入口（收口其余细分状态与多维筛选） */
  onOpenFilterSheet?: () => void;
  /** 抽屉里选中了非主 Tab 细分条件时展示当前名称（如「待放行」），否则默认「筛选」 */
  filterButtonLabel?: string;
  activeFilterCount?: number;
  className?: string;
}

/**
 * 方案 B + C 统一列表筛选栏：
 * 彻底淘汰椭圆胶囊串——左侧固定 3~4 个干净文字主 Tab（选中配香槟金/品牌短横条），
 * 右侧固定「筛选 ▾」触发底部抽屉承接其余细分环节与多维筛选，永不横向截断半个字。
 */
export function FilterBar<T extends string = string>({
  options,
  value,
  onChange,
  tone = 'navy',
  onOpenFilterSheet,
  filterButtonLabel,
  activeFilterCount = 0,
  className,
}: FilterBarProps<T>) {
  const colors = useThemeColors();
  const isNavy = tone === 'navy';
  const hasDrawerActive = activeFilterCount > 0 || Boolean(filterButtonLabel);

  return (
    <View className={cn('flex-row items-center justify-between gap-2', className)}>
      <View className="flex-1 flex-row items-center gap-4">
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <Pressable
              key={opt.value || '__all__'}
              onPress={() => onChange(opt.value)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              className="min-h-[40px] items-center justify-center pt-1 pb-2"
            >
              <Text
                variant="body-sm"
                maxFontSizeMultiplier={1.25}
                className={cn(
                  selected ? 'font-semibold' : 'font-normal',
                  !isNavy && (selected ? 'text-foreground' : 'text-foreground-secondary'),
                )}
                style={
                  isNavy
                    ? { color: selected ? colors.onNavy : colors.onNavySecondary }
                    : undefined
                }
              >
                {opt.label}
              </Text>
              <View
                className={cn(
                  'mt-1.5 h-[3px] w-5 rounded-full',
                  !selected && 'opacity-0',
                  selected && !isNavy && 'bg-brand',
                )}
                style={selected && isNavy ? { backgroundColor: colors.champagne } : undefined}
              />
            </Pressable>
          );
        })}
      </View>

      {onOpenFilterSheet ? (
        <Pressable
          onPress={onOpenFilterSheet}
          accessibilityRole="button"
          accessibilityLabel={
            hasDrawerActive
              ? `筛选，当前 ${filterButtonLabel ?? `已选 ${activeFilterCount} 项`}`
              : '更多筛选'
          }
          className={cn(
            'mb-1.5 min-h-[34px] flex-row items-center gap-1 rounded-full px-3 py-1 active:opacity-75',
            isNavy
              ? hasDrawerActive
                ? 'bg-brand-foreground/20'
                : 'bg-brand-foreground/10'
              : hasDrawerActive
                ? 'bg-brand-subtle'
                : 'bg-surface',
          )}
        >
          {hasDrawerActive ? (
            <View
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: isNavy ? colors.champagne : colors.brand }}
            />
          ) : (
            <SlidersHorizontal
              size={13}
              color={isNavy ? colors.onNavySecondary : colors.foregroundSecondary}
            />
          )}
          <Text
            variant="caption"
            maxFontSizeMultiplier={1.25}
            className={cn(
              hasDrawerActive ? 'font-semibold' : 'font-medium',
              !isNavy && (hasDrawerActive ? 'text-brand-text' : 'text-foreground-secondary'),
            )}
            style={
              isNavy
                ? { color: hasDrawerActive ? colors.champagne : colors.onNavySecondary }
                : undefined
            }
          >
            {filterButtonLabel ?? (activeFilterCount > 0 ? `筛选 ${activeFilterCount}` : '筛选')}
          </Text>
          <ChevronDown
            size={13}
            color={
              isNavy
                ? hasDrawerActive
                  ? colors.champagne
                  : colors.onNavySecondary
                : hasDrawerActive
                  ? colors.brandText
                  : colors.foregroundTertiary
            }
          />
        </Pressable>
      ) : null}
    </View>
  );
}
