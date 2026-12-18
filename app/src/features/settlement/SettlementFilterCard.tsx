import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check, ChevronDown } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';
import { BottomSheetModal } from '@/components/shared';
import { settlementDateRangeLabel } from './format';
import { SettlementFilterSheet, type SettlementFilters } from './SettlementFilterSheet';
import type { Party } from './types';

export interface SettlementFilterCardProps {
  filters: SettlementFilters;
  parties?: Party[];
  today: string;
  onChange: (next: SettlementFilters) => void;
}

/** 结算记录筛选入口：客户与日期分行展示，交互与统计页筛选卡一致。 */
export function SettlementFilterCard({
  filters,
  parties = [],
  today,
  onChange,
}: SettlementFilterCardProps) {
  const c = useThemeColors();
  const [partySheetOpen, setPartySheetOpen] = useState(false);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);

  const partyName = filters.party
    ? (parties.find((party) => party.code === filters.party)?.name ?? filters.party)
    : '';
  const dateLabel = settlementDateRangeLabel(filters.from, filters.to, today);

  const selectParty = (code: string) => {
    setPartySheetOpen(false);
    if (code !== filters.party) onChange({ ...filters, party: code });
  };

  return (
    <>
      <View className="overflow-hidden rounded-2xl bg-surface shadow-sm dark:border dark:border-border/60 dark:shadow-none">
        <Pressable
          onPress={() => setPartySheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`筛选客户，当前${partyName || '全部客户'}`}
          className="min-h-[52px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
        >
          <Text variant="body-sm" tone="secondary">
            客户
          </Text>
          <View className="flex-1 flex-row items-center justify-end gap-2 pl-4">
            <Text variant="body" className="font-medium" numberOfLines={1}>
              {partyName || '全部客户'}
            </Text>
            <ChevronDown size={16} color={c.foregroundTertiary} />
          </View>
        </Pressable>

        <Separator />

        <Pressable
          onPress={() => setDateSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`筛选日期，当前${dateLabel}`}
          className="min-h-[52px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
        >
          <Text variant="body-sm" tone="secondary">
            日期
          </Text>
          <View className="flex-1 flex-row items-center justify-end gap-2 pl-4">
            <Text variant="body" tabular className="font-medium" numberOfLines={1}>
              {dateLabel}
            </Text>
            <ChevronDown size={16} color={c.foregroundTertiary} />
          </View>
        </Pressable>
      </View>

      <BottomSheetModal
        visible={partySheetOpen}
        title="选择客户"
        onClose={() => setPartySheetOpen(false)}
      >
        <View className="overflow-hidden rounded-2xl bg-surface-secondary/60">
          <Pressable
            onPress={() => selectParty('')}
            accessibilityRole="button"
            accessibilityState={{ selected: !filters.party }}
            className="min-h-[48px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
          >
            <Text
              variant="body"
              className={!filters.party ? 'font-semibold text-brand-text' : undefined}
            >
              全部客户
            </Text>
            {!filters.party ? <Check size={18} color={c.brandText} /> : null}
          </Pressable>
          {parties.map((party) => {
            const selected = party.code === filters.party;
            return (
              <React.Fragment key={party.code}>
                <Separator />
                <Pressable
                  onPress={() => selectParty(party.code)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className="min-h-[48px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
                >
                  <Text
                    variant="body"
                    className={cn('flex-1 pr-3', selected && 'font-semibold text-brand-text')}
                  >
                    {party.name}
                  </Text>
                  {selected ? <Check size={18} color={c.brandText} /> : null}
                </Pressable>
              </React.Fragment>
            );
          })}
        </View>
      </BottomSheetModal>

      <SettlementFilterSheet
        visible={dateSheetOpen}
        title="选择日期范围"
        values={filters}
        parties={parties}
        showPartyFilter={false}
        today={today}
        onApply={(next) => onChange({ ...next, party: filters.party })}
        onClose={() => setDateSheetOpen(false)}
      />
    </>
  );
}
