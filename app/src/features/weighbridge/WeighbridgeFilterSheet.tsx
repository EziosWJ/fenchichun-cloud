import React from 'react';
import { Pressable, View } from 'react-native';
import { Button, cn, Text } from '@/components/ui';
import { BottomSheetModal, SearchableSelect, type SelectOption } from '@/components/shared';
import { countActiveFilters, type WeighbridgeFilterValues } from './types';

export { countActiveFilters, type WeighbridgeFilterValues };

const DIRECTION_OPTIONS: { value: WeighbridgeFilterValues['direction']; label: string }[] = [
  { value: undefined, label: '全部' },
  { value: 'inbound', label: '入厂' },
  { value: 'outbound', label: '出厂' },
];

const STATUS_OPTIONS: { value: WeighbridgeFilterValues['status']; label: string }[] = [
  { value: undefined, label: '全部' },
  { value: 'valid', label: '有效' },
  { value: 'void', label: '已作废' },
];

const ENTRY_TYPE_OPTIONS: { value: WeighbridgeFilterValues['entryType']; label: string }[] = [
  { value: undefined, label: '全部' },
  { value: 'manual_supplement', label: '仅人工补单' },
];

export interface WeighbridgeFilterSheetProps {
  visible: boolean;
  values: WeighbridgeFilterValues;
  onChange: (values: WeighbridgeFilterValues) => void;
  onApply: () => void;
  onReset: () => void;
  onClose: () => void;
  siteOptions: SelectOption<string>[];
  materialOptions: SelectOption<string>[];
  partyOptions: SelectOption<string>[];
  sitesLoading?: boolean;
  materialsLoading?: boolean;
  partiesLoading?: boolean;
}

function FilterChipGroup<T extends string | undefined>({
  title,
  options,
  value,
  onSelect,
}: {
  title: string;
  options: { value: T; label: string }[];
  value: T;
  onSelect: (next: T) => void;
}) {
  return (
    <View className="gap-2">
      <Text variant="body-sm" className="font-semibold">
        {title}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <Pressable
              key={option.label}
              onPress={() => onSelect(option.value)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              className={cn(
                'min-h-[40px] items-center justify-center rounded-full border px-4',
                selected
                  ? 'border-brand-text/40 bg-brand-subtle'
                  : 'border-border bg-surface active:bg-surface-secondary',
              )}
            >
              <Text
                variant="body-sm"
                tone={selected ? 'brand' : 'secondary'}
                maxFontSizeMultiplier={1.4}
                className={selected ? 'font-semibold' : undefined}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function WeighbridgeFilterSheet({
  visible,
  values,
  onChange,
  onApply,
  onReset,
  onClose,
  siteOptions,
  materialOptions,
  partyOptions,
  sitesLoading = false,
  materialsLoading = false,
  partiesLoading = false,
}: WeighbridgeFilterSheetProps) {
  const activeCount = countActiveFilters(values);

  return (
    <BottomSheetModal
      visible={visible}
      title="筛选过磅单"
      subtitle={activeCount > 0 ? `已选择 ${activeCount} 项条件` : undefined}
      onClose={onClose}
      footer={
        <View className="flex-row gap-2 pb-1">
          <Button label="清空" variant="secondary" className="flex-1" onPress={onReset} />
          <Button label="查看结果" className="flex-1" onPress={onApply} />
        </View>
      }
    >
      <View className="gap-4 pb-2">
        <FilterChipGroup
          title="方向"
          options={DIRECTION_OPTIONS}
          value={values.direction}
          onSelect={(direction) => onChange({ ...values, direction })}
        />

        <FilterChipGroup
          title="状态"
          options={STATUS_OPTIONS}
          value={values.status}
          onSelect={(status) => onChange({ ...values, status })}
        />

        <FilterChipGroup
          title="录入方式"
          options={ENTRY_TYPE_OPTIONS}
          value={values.entryType}
          onSelect={(entryType) => onChange({ ...values, entryType })}
        />

        <View className="gap-3 pt-1">
          <SearchableSelect
            title="选择过磅厂区"
            placeholder="全部厂区"
            searchPlaceholder="搜索厂区名称或编码..."
            options={siteOptions}
            value={values.siteCode}
            loading={sitesLoading}
            clearable
            onChange={(value) => onChange({ ...values, siteCode: value })}
          />
          <SearchableSelect
            title="选择过磅物料"
            placeholder="全部物料"
            searchPlaceholder="搜索物料名称或编码..."
            options={materialOptions}
            value={values.materialCode}
            loading={materialsLoading}
            clearable
            onChange={(value) => onChange({ ...values, materialCode: value })}
          />
          <SearchableSelect
            title="选择往来主体"
            placeholder="全部往来主体"
            searchPlaceholder="搜索供货商或客户..."
            options={partyOptions}
            value={values.partyCode}
            loading={partiesLoading}
            clearable
            onChange={(value) => onChange({ ...values, partyCode: value })}
          />
        </View>
      </View>
    </BottomSheetModal>
  );
}
