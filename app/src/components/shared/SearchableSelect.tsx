import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { Check, ChevronDown, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, getFieldBoxClass, Separator, Text, type FieldAppearance } from '@/components/ui';
import { BottomSheetModal } from './BottomSheetModal';
import { SearchBar } from './SearchBar';
import { StatusBadge } from './StatusBadge';
import { filterSelectOptions, type SelectOption } from './selectUtils';

interface BaseSelectProps<T extends string | number = string> {
  options: readonly SelectOption<T>[];
  placeholder?: string;
  title?: string;
  subtitle?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  onSearchChange?: (query: string) => void;
  clearable?: boolean;
  disabled?: boolean;
  loading?: boolean;
  error?: string;
  emptyText?: string;
  appearance?: FieldAppearance;
  /** 自定义触发器（例如方向 2 的无灰框 FormRow 或 HeroFormStage 毛玻璃胶囊） */
  renderTrigger?: (ctx: {
    open: () => void;
    clear: () => void;
    displayLabel: string;
    hasValue: boolean;
  }) => React.ReactNode;
  className?: string;
}

export interface SingleSelectProps<T extends string | number = string> extends BaseSelectProps<T> {
  multiple?: false;
  value?: T | null;
  onChange: (value: T | undefined, option?: SelectOption<T>) => void;
}

export interface MultiSelectProps<T extends string | number = string> extends BaseSelectProps<T> {
  multiple: true;
  value?: readonly T[];
  onChange: (values: T[], options: SelectOption<T>[]) => void;
}

export type SearchableSelectProps<T extends string | number = string> =
  | SingleSelectProps<T>
  | MultiSelectProps<T>;

export function SearchableSelect<T extends string | number = string>(
  props: SearchableSelectProps<T>,
) {
  const {
    options,
    placeholder = '请选择',
    title = '请选择',
    subtitle,
    searchable = true,
    searchPlaceholder = '输入关键词搜索...',
    onSearchChange,
    clearable = false,
    disabled = false,
    loading = false,
    error,
    emptyText = '未找到匹配项',
    appearance = 'filled',
    renderTrigger,
    className,
  } = props;

  const colors = useThemeColors();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [draftValues, setDraftValues] = useState<T[]>([]);

  const isMultiple = props.multiple === true;

  const handleOpen = () => {
    if (disabled) return;
    setQuery('');
    onSearchChange?.('');
    if (isMultiple) {
      setDraftValues([...(props.value ?? [])]);
    }
    setOpen(true);
  };

  const handleQueryChange = (text: string) => {
    setQuery(text);
    onSearchChange?.(text);
  };

  const filteredOptions = useMemo(() => {
    if (onSearchChange) return [...options];
    return filterSelectOptions(options, query);
  }, [options, query, onSearchChange]);

  const selectedSingle = useMemo(() => {
    if (isMultiple || props.value === undefined || props.value === null) return undefined;
    return options.find((opt) => opt.value === props.value);
  }, [isMultiple, options, props.value]);

  const selectedMultiList = useMemo(() => {
    if (!isMultiple) return [];
    const set = new Set(props.value ?? []);
    return options.filter((opt) => set.has(opt.value));
  }, [isMultiple, options, props.value]);

  const hasValue = isMultiple ? selectedMultiList.length > 0 : selectedSingle !== undefined;

  const displayLabel = isMultiple
    ? selectedMultiList.length > 0
      ? selectedMultiList.map((o) => o.label).join('、')
      : placeholder
    : selectedSingle?.label ?? placeholder;

  const handleClear = () => {
    if (disabled) return;
    if (isMultiple) {
      props.onChange([], []);
    } else {
      props.onChange(undefined, undefined);
    }
  };

  const handleSelectItem = (opt: SelectOption<T>) => {
    if (opt.disabled) return;
    if (isMultiple) {
      setDraftValues((prev) =>
        prev.includes(opt.value) ? prev.filter((v) => v !== opt.value) : [...prev, opt.value],
      );
      return;
    }
    props.onChange(opt.value, opt);
    setOpen(false);
  };

  const handleConfirmMulti = () => {
    if (!isMultiple) return;
    const set = new Set(draftValues);
    const chosen = options.filter((opt) => set.has(opt.value));
    props.onChange(draftValues, chosen);
    setOpen(false);
  };

  return (
    <>
      {renderTrigger ? (
        renderTrigger({
          open: handleOpen,
          clear: handleClear,
          displayLabel,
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
              {displayLabel}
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
          isMultiple ? (
            <View className="flex-row gap-3">
              <Button
                label="清空"
                variant="tonal"
                size="sm"
                className="flex-1 rounded-full"
                onPress={() => setDraftValues([])}
              />
              <Button
                label={`确定 (${draftValues.length})`}
                size="sm"
                className="flex-1 rounded-full"
                onPress={handleConfirmMulti}
              />
            </View>
          ) : undefined
        }
      >
        {searchable ? (
          <SearchBar
            value={query}
            onChangeText={handleQueryChange}
            placeholder={searchPlaceholder}
            appearance="filled"
            className="mb-3"
          />
        ) : null}

        {loading ? (
          <View className="items-center justify-center py-10">
            <ActivityIndicator size="small" color={colors.brand} />
            <Text variant="caption" tone="secondary" className="mt-2">
              正在加载选项...
            </Text>
          </View>
        ) : (
          <FlatList
            data={filteredOptions}
            keyExtractor={(item) => String(item.value)}
            keyboardShouldPersistTaps="handled"
            className="max-h-[380px]"
            ItemSeparatorComponent={() => <Separator />}
            ListEmptyComponent={
              <View className="items-center justify-center py-10">
                <Text variant="body-sm" tone="secondary">
                  {emptyText}
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const selected = isMultiple
                ? draftValues.includes(item.value)
                : props.value === item.value;

              return (
                <Pressable
                  disabled={item.disabled}
                  onPress={() => handleSelectItem(item)}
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

                  {selected ? <Check size={18} color={colors.brandText} /> : null}
                </Pressable>
              );
            }}
          />
        )}
      </BottomSheetModal>
    </>
  );
}
