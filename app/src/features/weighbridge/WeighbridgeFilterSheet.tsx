import React from 'react';
import { Pressable, View } from 'react-native';
import { Button, cn, Text } from '@/components/ui';
import { BottomSheetModal, SearchableSelect, type SelectOption } from '@/components/shared';

export type WeighbridgeFilterType = 'all' | 'inbound' | 'outbound' | 'void';

export interface WeighbridgeFilterValues {
  filter: WeighbridgeFilterType;
  siteCode?: string;
  materialCode?: string;
  partyCode?: string;
}

const FILTER_OPTIONS: { value: WeighbridgeFilterType; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'inbound', label: '入厂' },
  { value: 'outbound', label: '出厂' },
  { value: 'void', label: '已作废' },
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
  const activeCount =
    (values.filter !== 'all' ? 1 : 0) +
    (values.siteCode ? 1 : 0) +
    (values.materialCode ? 1 : 0) +
    (values.partyCode ? 1 : 0);

  return (
    <BottomSheetModal
      visible={visible}
      title="筛选过磅单"
      subtitle={activeCount > 0 ? `已选择 ${activeCount} 项条件` : '选择方向、厂区、物料或往来主体'}
      onClose={onClose}
      footer={
        <View className="flex-row gap-2 pb-1">
          <Button label="清空" variant="secondary" className="flex-1" onPress={onReset} />
          <Button label="查看结果" className="flex-1" onPress={onApply} />
        </View>
      }
    >
      <View className="gap-5 pb-2">
        <View className="gap-2">
          <Text variant="body-sm" className="font-semibold">
            方向 / 状态
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {FILTER_OPTIONS.map((option) => {
              const selected = values.filter === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => onChange({ ...values, filter: option.value })}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className={cn(
                    'min-h-[44px] items-center justify-center rounded-full border px-4',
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

        <View className="gap-3">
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
