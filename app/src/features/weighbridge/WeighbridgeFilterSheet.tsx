import React from 'react';
import { Separator } from '@/components/ui';
import {
  FilterOptionGroup,
  FilterSheet,
  FormRow,
  SearchableSelect,
  SectionCard,
  type FilterSheetOption,
  type SelectOption,
} from '@/components/shared';
import { countActiveFilters, type WeighbridgeFilterValues } from './types';

export { countActiveFilters, type WeighbridgeFilterValues };

type DirectionValue = '' | 'inbound' | 'outbound';
type StatusValue = '' | 'valid' | 'void';
type EntryTypeValue = '' | 'manual_supplement';

const DIRECTION_OPTIONS: readonly FilterSheetOption<DirectionValue>[] = [
  { value: '', label: '全部' },
  { value: 'inbound', label: '入厂' },
  { value: 'outbound', label: '出厂' },
];

const STATUS_OPTIONS: readonly FilterSheetOption<StatusValue>[] = [
  { value: '', label: '全部' },
  { value: 'valid', label: '有效' },
  { value: 'void', label: '已作废' },
];

const ENTRY_TYPE_OPTIONS: readonly FilterSheetOption<EntryTypeValue>[] = [
  { value: '', label: '全部' },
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
  const selectedSiteLabel = values.siteCode
    ? siteOptions.find((option) => option.value === values.siteCode)?.label ?? values.siteCode
    : undefined;
  const selectedMaterialLabel = values.materialCode
    ? materialOptions.find((option) => option.value === values.materialCode)?.label ??
      values.materialCode
    : undefined;
  const selectedPartyLabel = values.partyCode
    ? partyOptions.find((option) => option.value === values.partyCode)?.label ?? values.partyCode
    : undefined;

  return (
    <FilterSheet
      visible={visible}
      title="筛选过磅单"
      subtitle={activeCount > 0 ? `已选 ${activeCount} 项` : undefined}
      onReset={onReset}
      resetLabel="清空"
      resetDisabled={activeCount === 0}
      onApply={onApply}
      applyLabel="查看结果"
      onClose={onClose}
    >
      <FilterOptionGroup
        title="方向"
        columns={3}
        options={DIRECTION_OPTIONS}
        value={values.direction ?? ''}
        onChange={(direction) =>
          onChange({ ...values, direction: direction || undefined })
        }
      />

      <FilterOptionGroup
        title="状态"
        columns={3}
        options={STATUS_OPTIONS}
        value={values.status ?? ''}
        onChange={(status) =>
          onChange({ ...values, status: status || undefined })
        }
      />

      <FilterOptionGroup
        title="录入方式"
        columns={2}
        options={ENTRY_TYPE_OPTIONS}
        value={values.entryType ?? ''}
        onChange={(entryType) =>
          onChange({ ...values, entryType: entryType || undefined })
        }
      />

      <SectionCard contentPadding="none" className="bg-surface-secondary/60 shadow-none">
        <SearchableSelect
          title="选择过磅厂区"
          placeholder="全部厂区"
          searchPlaceholder="搜索厂区名称或编码"
          options={siteOptions}
          value={values.siteCode}
          loading={sitesLoading}
          clearable
          onChange={(value) => onChange({ ...values, siteCode: value })}
          renderTrigger={({ open }) => (
            <FormRow
              label="过磅厂区"
              value={selectedSiteLabel}
              placeholder="全部厂区"
              onPress={open}
            />
          )}
        />
        <Separator />
        <SearchableSelect
          title="选择过磅物料"
          placeholder="全部物料"
          searchPlaceholder="搜索物料名称或编码"
          options={materialOptions}
          value={values.materialCode}
          loading={materialsLoading}
          clearable
          onChange={(value) => onChange({ ...values, materialCode: value })}
          renderTrigger={({ open }) => (
            <FormRow
              label="过磅物料"
              value={selectedMaterialLabel}
              placeholder="全部物料"
              onPress={open}
            />
          )}
        />
        <Separator />
        <SearchableSelect
          title="选择往来主体"
          placeholder="全部往来主体"
          searchPlaceholder="搜索供货商或客户"
          options={partyOptions}
          value={values.partyCode}
          loading={partiesLoading}
          clearable
          onChange={(value) => onChange({ ...values, partyCode: value })}
          renderTrigger={({ open }) => (
            <FormRow
              label="往来主体"
              value={selectedPartyLabel}
              placeholder="全部往来主体"
              onPress={open}
            />
          )}
        />
      </SectionCard>
    </FilterSheet>
  );
}
