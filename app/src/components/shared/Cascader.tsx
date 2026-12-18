import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { Check, ChevronDown, ChevronRight, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, getFieldBoxClass, Separator, Text, type FieldAppearance } from '@/components/ui';
import { BottomSheetModal } from './BottomSheetModal';
import { SearchBar } from './SearchBar';
import { StatusBadge } from './StatusBadge';
import {
  type CascaderOption,
  filterCascaderOptions,
  findCascaderPath,
  formatCascaderDisplay,
  getCascaderLevelOptions,
} from './selectUtils';

export interface CascaderProps<T extends string | number = string> {
  options: readonly CascaderOption<T>[];
  value?: readonly T[];
  onChange: (values: T[], selectedOptions: CascaderOption<T>[]) => void;
  levelLabels?: readonly string[];
  placeholder?: string;
  title?: string;
  subtitle?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  clearable?: boolean;
  changeOnSelect?: boolean;
  separator?: string;
  disabled?: boolean;
  error?: string;
  emptyText?: string;
  appearance?: FieldAppearance;
  /** 自定义触发器（例如方向 2 的无灰框 FormRow 或 HeroFormStage 毛玻璃胶囊） */
  renderTrigger?: (ctx: {
    open: () => void;
    clear: () => void;
    displayValue: string;
    hasValue: boolean;
  }) => React.ReactNode;
  className?: string;
}

export function Cascader<T extends string | number = string>({
  options,
  value = [],
  onChange,
  levelLabels,
  placeholder = '请选择',
  title = '级联选择',
  subtitle,
  searchable = true,
  searchPlaceholder = '搜索当前层级...',
  clearable = false,
  changeOnSelect = false,
  separator = ' / ',
  disabled = false,
  error,
  emptyText = '暂无可选项',
  appearance = 'filled',
  renderTrigger,
  className,
}: CascaderProps<T>) {
  const colors = useThemeColors();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activePath, setActivePath] = useState<T[]>([]);
  const [activeLevel, setActiveLevel] = useState(0);

  const selectedNodes = useMemo(() => findCascaderPath(options, value), [options, value]);
  const displayValue = useMemo(
    () => formatCascaderDisplay(selectedNodes, separator),
    [selectedNodes, separator],
  );

  const handleOpen = () => {
    if (disabled) return;
    setQuery('');
    const resolved = findCascaderPath(options, value);
    const nextPath = resolved.map((n) => n.value);
    setActivePath(nextPath);
    if (resolved.length > 0 && resolved[resolved.length - 1]?.children?.length) {
      setActiveLevel(resolved.length);
    } else {
      setActiveLevel(Math.max(0, resolved.length - 1));
    }
    setOpen(true);
  };

  const draftNodes = useMemo(
    () => findCascaderPath(options, activePath),
    [options, activePath],
  );

  const levelOptions = useMemo(
    () => getCascaderLevelOptions(options, activePath, activeLevel),
    [options, activePath, activeLevel],
  );

  const filteredOptions = useMemo(
    () => filterCascaderOptions(levelOptions, query),
    [levelOptions, query],
  );

  const breadcrumbs = useMemo(() => {
    const items: { level: number; label: string; active: boolean }[] = [];
    for (let i = 0; i < draftNodes.length; i++) {
      items.push({
        level: i,
        label: draftNodes[i]!.label,
        active: activeLevel === i,
      });
    }
    const showPendingTab =
      activeLevel >= draftNodes.length ||
      (draftNodes.length > 0 && Boolean(draftNodes[draftNodes.length - 1]?.children?.length));

    if (showPendingTab && items.length <= activeLevel) {
      const levelIdx = draftNodes.length;
      const fallbackLabel = levelLabels?.[levelIdx] ?? `第 ${levelIdx + 1} 级`;
      items.push({
        level: levelIdx,
        label: `请选择${fallbackLabel}`,
        active: activeLevel === levelIdx,
      });
    }
    if (items.length === 0) {
      items.push({
        level: 0,
        label: levelLabels?.[0] ?? '请选择',
        active: true,
      });
    }
    return items;
  }, [draftNodes, activeLevel, levelLabels]);

  const handleSelectNode = (node: CascaderOption<T>) => {
    if (node.disabled) return;
    const nextPath = [...activePath.slice(0, activeLevel), node.value];
    const nextNodes = findCascaderPath(options, nextPath);

    if (node.children && node.children.length > 0) {
      setActivePath(nextPath);
      setActiveLevel(activeLevel + 1);
      setQuery('');
      return;
    }

    onChange(nextPath, nextNodes);
    setOpen(false);
  };

  const handleConfirmCurrent = () => {
    const nodes = findCascaderPath(options, activePath);
    onChange(activePath, nodes);
    setOpen(false);
  };

  const handleBreadcrumbPress = (level: number) => {
    setActiveLevel(level);
    setQuery('');
  };

  const handleClear = () => {
    if (disabled) return;
    onChange([], []);
  };

  const hasValue = selectedNodes.length > 0;

  return (
    <>
      {renderTrigger ? (
        renderTrigger({
          open: handleOpen,
          clear: handleClear,
          displayValue,
          hasValue,
        })
      ) : (
        <View
          className={cn(
            getFieldBoxClass({
              appearance,
              disabled,
              error: Boolean(error),
            }),
            'gap-1.5 py-2.5',
            className,
          )}
        >
          <Pressable
            disabled={disabled}
            onPress={handleOpen}
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityState={{ disabled }}
            className="min-w-0 flex-1 flex-row items-center self-stretch active:opacity-60"
          >
            <Text
              variant="body"
              tone={disabled ? 'tertiary' : hasValue ? 'default' : 'tertiary'}
              numberOfLines={1}
              className="flex-1"
            >
              {hasValue ? displayValue : placeholder}
            </Text>
          </Pressable>

          {clearable && hasValue && !disabled ? (
            <Pressable
              onPress={handleClear}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="清空选择"
              className="p-1"
            >
              <X size={16} color={colors.foregroundSecondary} />
            </Pressable>
          ) : null}
          <Pressable
            disabled={disabled}
            onPress={handleOpen}
            accessible={false}
            hitSlop={8}
            className="justify-center"
          >
            <ChevronDown
              size={18}
              color={disabled ? colors.disabledForeground : colors.foregroundTertiary}
            />
          </Pressable>
        </View>
      )}

      <BottomSheetModal
        visible={open}
        title={title}
        subtitle={subtitle}
        onClose={() => setOpen(false)}
        scrollable={false}
        footer={
          changeOnSelect && draftNodes.length > 0 ? (
            <View className="flex-row gap-3">
              <Button
                label="重置"
                variant="tonal"
                size="sm"
                className="flex-1 rounded-full"
                onPress={() => {
                  setActivePath([]);
                  setActiveLevel(0);
                  setQuery('');
                }}
              />
              <Button
                label={`确认选择：${draftNodes[draftNodes.length - 1]?.label ?? ''}`}
                size="sm"
                className="flex-[2] rounded-full"
                onPress={handleConfirmCurrent}
              />
            </View>
          ) : undefined
        }
      >
        <View className="mb-3 border-b border-border/50">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="flex-row items-center gap-4"
          >
            {breadcrumbs.map((crumb) => (
              <Pressable
                key={crumb.level}
                onPress={() => handleBreadcrumbPress(crumb.level)}
                accessibilityRole="tab"
                accessibilityState={{ selected: crumb.active }}
                className="items-center pb-2 pt-1"
              >
                <Text
                  variant="body-sm"
                  tone={crumb.active ? 'brand' : 'secondary'}
                  className={cn(crumb.active ? 'font-semibold' : 'font-normal')}
                >
                  {crumb.label}
                </Text>
                <View
                  className={cn(
                    'mt-1.5 h-[2.5px] w-5 rounded-full',
                    crumb.active ? 'bg-brand' : 'opacity-0',
                  )}
                />
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {searchable ? (
          <SearchBar
            value={query}
            onChangeText={setQuery}
            placeholder={searchPlaceholder}
            appearance="filled"
            className="mb-3"
          />
        ) : null}

        <FlatList
          data={filteredOptions}
          keyExtractor={(item) => String(item.value)}
          keyboardShouldPersistTaps="handled"
          className="max-h-[360px]"
          ItemSeparatorComponent={() => <Separator />}
          ListEmptyComponent={
            <View className="items-center justify-center py-10">
              <Text variant="body-sm" tone="secondary">
                {emptyText}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const hasChildren = Boolean(item.children && item.children.length > 0);
            const selected = activePath[activeLevel] === item.value;

            return (
              <Pressable
                disabled={item.disabled}
                onPress={() => handleSelectNode(item)}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: Boolean(item.disabled) }}
                className={cn(
                  'min-h-[52px] flex-row items-center justify-between gap-3 rounded-xl px-3 py-2.5',
                  selected ? 'bg-brand-subtle' : 'active:bg-surface-secondary',
                  item.disabled && 'opacity-40',
                )}
              >
                <View className="flex-1 gap-0.5">
                  <View className="flex-row items-center gap-2">
                    <Text
                      variant="body"
                      tone={selected ? 'brand' : 'default'}
                      className={cn('shrink', selected && 'font-semibold')}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                    {item.badge ? (
                      <StatusBadge label={item.badge} tone={item.badgeTone ?? 'neutral'} />
                    ) : null}
                  </View>
                  {item.subtitle ? (
                    <Text variant="caption" tone="secondary" numberOfLines={2}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>

                <View className="flex-row items-center gap-1.5">
                  {selected ? <Check size={18} color={colors.brandText} /> : null}
                  {hasChildren ? (
                    <ChevronRight size={18} color={colors.foregroundTertiary} />
                  ) : null}
                </View>
              </Pressable>
            );
          }}
        />
      </BottomSheetModal>
    </>
  );
}
