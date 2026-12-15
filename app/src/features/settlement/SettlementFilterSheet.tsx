import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SlidersHorizontal, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Text } from '@/components/ui';
import { BottomSheetModal, DateField, SearchableSelect } from '@/components/shared';
import { matchDatePreset, presetDateRange, type DatePreset } from './format';
import type { Party } from './types';

export interface SettlementFilters {
  party: string;
  from: string;
  to: string;
}

const PRESET_OPTIONS: { value: DatePreset; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: '7d', label: '近7天' },
  { value: '30d', label: '近30天' },
  { value: 'month', label: '本月' },
];

export interface SettlementFilterBarProps {
  filters: SettlementFilters;
  parties?: Party[];
  showPartyFilter?: boolean;
  today: string;
  onChange: (next: SettlementFilters) => void;
  onOpenSheet: () => void;
}

export function SettlementFilterBar({
  filters,
  parties = [],
  showPartyFilter = false,
  today,
  onChange,
  onOpenSheet,
}: SettlementFilterBarProps) {
  const c = useThemeColors();
  const activePreset = matchDatePreset(filters.from, filters.to, today);
  const partyName = filters.party
    ? (parties.find((p) => p.code === filters.party)?.name ?? filters.party)
    : '';
  const activeCount =
    (showPartyFilter && filters.party ? 1 : 0) + (filters.from || filters.to ? 1 : 0);

  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-2">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="flex-1"
          contentContainerClassName="flex-row items-center gap-1.5"
        >
          {PRESET_OPTIONS.map((opt) => {
            const selected = activePreset === opt.value;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => onChange({ ...filters, ...presetDateRange(opt.value, today) })}
                className={cn(
                  'min-h-[40px] items-center justify-center rounded-full border px-3.5',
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
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="筛选条件"
          onPress={onOpenSheet}
          className={cn(
            'min-h-[40px] flex-row items-center gap-1.5 rounded-full border px-3.5',
            activeCount > 0
              ? 'border-brand-text/40 bg-brand-subtle'
              : 'border-border bg-surface active:bg-surface-secondary',
          )}
        >
          <SlidersHorizontal
            size={16}
            color={activeCount > 0 ? c.brandText : c.foregroundSecondary}
          />
          <Text
            variant="body-sm"
            tone={activeCount > 0 ? 'brand' : 'secondary'}
            maxFontSizeMultiplier={1.4}
            className={activeCount > 0 ? 'font-semibold' : undefined}
          >
            筛选{activeCount > 0 ? `(${activeCount})` : ''}
          </Text>
        </Pressable>
      </View>

      {(showPartyFilter && partyName) || activePreset === 'custom' ? (
        <View className="flex-row flex-wrap items-center gap-2">
          {showPartyFilter && partyName ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`清除客户筛选 ${partyName}`}
              onPress={() => onChange({ ...filters, party: '' })}
              className="min-h-[32px] flex-row items-center gap-1.5 rounded-full border border-border bg-surface px-3 active:bg-surface-secondary"
            >
              <Text variant="caption" tone="secondary" maxFontSizeMultiplier={1.3}>
                客户：{partyName}
              </Text>
              <X size={13} color={c.foregroundSecondary} />
            </Pressable>
          ) : null}
          {activePreset === 'custom' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清除自定义日期筛选"
              onPress={() => onChange({ ...filters, from: '', to: '' })}
              className="min-h-[32px] flex-row items-center gap-1.5 rounded-full border border-border bg-surface px-3 active:bg-surface-secondary"
            >
              <Text variant="caption" tone="secondary" tabular maxFontSizeMultiplier={1.3}>
                {filters.from || '不限'} ~ {filters.to || '至今'}
              </Text>
              <X size={13} color={c.foregroundSecondary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export interface SettlementFilterSheetProps {
  visible: boolean;
  values: SettlementFilters;
  parties?: Party[];
  showPartyFilter?: boolean;
  today: string;
  onApply: (next: SettlementFilters) => void;
  onClose: () => void;
}

export function SettlementFilterSheet(props: SettlementFilterSheetProps) {
  if (!props.visible) return null;
  return <FilterSheetContent {...props} />;
}

function FilterSheetContent({
  visible,
  values,
  parties = [],
  showPartyFilter = false,
  today,
  onApply,
  onClose,
}: SettlementFilterSheetProps) {
  const [draft, setDraft] = useState<SettlementFilters>(values);
  const activePreset = matchDatePreset(draft.from, draft.to, today);

  return (
    <BottomSheetModal
      visible={visible}
      title="筛选结算记录"
      onClose={onClose}
      footer={
        <View className="flex-row gap-2 pb-1">
          <Button
            label="清空"
            variant="secondary"
            className="flex-1"
            onPress={() => {
              onApply({ party: '', from: '', to: '' });
              onClose();
            }}
          />
          <Button
            label="应用"
            className="flex-1"
            onPress={() => {
              onApply(draft);
              onClose();
            }}
          />
        </View>
      }
    >
      <View className="gap-4 pb-2">
        {showPartyFilter ? (
          <SearchableSelect
            title="选择客户"
            placeholder="全部客户"
            searchPlaceholder="搜索客户名称或编码..."
            clearable
            value={draft.party || undefined}
            options={parties.map((p) => ({
              value: p.code,
              label: p.name,
              subtitle: p.code,
            }))}
            onChange={(v) => setDraft((prev) => ({ ...prev, party: v ?? '' }))}
          />
        ) : null}

        <View className="gap-2">
          <Text variant="body-sm" className="font-semibold">
            业务日范围
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {PRESET_OPTIONS.map((opt) => {
              const selected = activePreset === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() =>
                    setDraft((prev) => ({ ...prev, ...presetDateRange(opt.value, today) }))
                  }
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
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View className="flex-row gap-2">
          <DateField
            className="flex-1"
            title="起始日期"
            placeholder="起始日期"
            maxDate={draft.to || undefined}
            clearable
            value={draft.from}
            onChange={(from) => setDraft((prev) => ({ ...prev, from }))}
          />
          <DateField
            className="flex-1"
            title="截止日期"
            placeholder="截止日期"
            minDate={draft.from || undefined}
            clearable
            value={draft.to}
            onChange={(to) => setDraft((prev) => ({ ...prev, to }))}
          />
        </View>
      </View>
    </BottomSheetModal>
  );
}
