import React from 'react';
import { Pressable, View } from 'react-native';
import { FileText } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';
import type {
  MaterialStatsDayGroup,
  MaterialStatsDisplayRecord,
  MaterialStatsRecord,
} from './types';
import { formatMaterialTonnes } from './utils';

export interface MaterialStatsCardSummaryProps {
  summaryLabel: string;
  dateText: string;
  partyName?: string;
  totalNetMilliTonne: number;
  ticketCount: number;
  days: number;
  records: MaterialStatsRecord[];
}

function MetricTile({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit: string;
}) {
  return (
    <View className="flex-1 rounded-lg bg-surface-secondary px-3 py-3">
      <Text variant="caption" tone="secondary">
        {label}
      </Text>
      <View className="mt-2 flex-row items-baseline justify-end gap-1">
        <Text variant="title-sm" tabular className="font-bold">
          {value}
        </Text>
        <Text variant="caption" tone="secondary">
          {unit}
        </Text>
      </View>
    </View>
  );
}

export function MaterialStatsCardSummary({
  summaryLabel,
  dateText,
  partyName,
  totalNetMilliTonne,
  ticketCount,
  days,
  records,
}: MaterialStatsCardSummaryProps) {
  const perTicket =
    ticketCount > 0 ? Math.round(totalNetMilliTonne / ticketCount) : 0;
  const perDay = days > 0 ? Math.round(totalNetMilliTonne / days) : 0;
  const maxTicket = records.reduce(
    (max, record) => Math.max(max, record.netMilliTonne),
    0,
  );

  return (
    <View className="mb-4 rounded-xl border border-border bg-surface p-4">
      <View className="flex-row items-center justify-between gap-2">
        <Text variant="body-sm" tone="secondary" className="font-medium">
          {summaryLabel}
        </Text>
        <Text variant="caption" tone="tertiary" numberOfLines={1}>
          {dateText}
          {partyName ? ` · ${partyName}` : ''}
        </Text>
      </View>

      <View className="mt-3 rounded-lg bg-brand-subtle px-4 py-3">
        <Text variant="caption" tone="brand" className="font-medium">
          总净重
        </Text>
        <View className="mt-2 flex-row items-baseline justify-end gap-1">
          <Text variant="display" tone="brand" tabular className="font-bold">
            {formatMaterialTonnes(totalNetMilliTonne)}
          </Text>
          <Text variant="body-sm" tone="brand" className="font-medium">
            吨
          </Text>
        </View>
      </View>

      <View className="mt-2 flex-row gap-2">
        <MetricTile label="车次" value={String(ticketCount)} unit="车" />
        <MetricTile label="单均净重" value={formatMaterialTonnes(perTicket)} unit="吨" />
      </View>
      <View className="mt-2 flex-row gap-2">
        <MetricTile label="日均净重" value={formatMaterialTonnes(perDay)} unit="吨" />
        <MetricTile label="最高单" value={formatMaterialTonnes(maxTicket)} unit="吨" />
      </View>
    </View>
  );
}

export interface MaterialStatsClassicGroupsProps {
  groups: MaterialStatsDayGroup[];
  showParty: boolean;
}

export function MaterialStatsClassicGroups({
  groups,
  showParty,
}: MaterialStatsClassicGroupsProps) {
  return (
    <View className="gap-4">
      {groups.map((group) => (
        <View key={group.date}>
          <View className="mb-2 flex-row items-center justify-between px-1">
            <Text variant="caption" tone="secondary" className="font-medium">
              {group.label}
            </Text>
            <Text variant="caption" tone="secondary" tabular>
              {group.total} 吨
            </Text>
          </View>
          <View className="overflow-hidden rounded-2xl border border-border bg-surface">
            {group.records.map((record, index) => (
              <React.Fragment key={record.ticketNo}>
                {index > 0 ? <Separator /> : null}
                <View className="flex-row items-center justify-between gap-3 px-4 py-3">
                  <View className="flex-1">
                    <View className="flex-row items-center gap-2.5">
                      <Text variant="caption" tone="secondary" tabular>
                        {record.time}
                      </Text>
                      <Text variant="body-strong" tabular>
                        {record.plate}
                      </Text>
                    </View>
                    {showParty ? (
                      <Text
                        variant="caption"
                        tone="secondary"
                        className="mt-0.5"
                        numberOfLines={1}
                      >
                        {record.customer}
                      </Text>
                    ) : null}
                  </View>
                  <View className="flex-row items-baseline gap-1">
                    <Text variant="body-strong" tabular>
                      {record.weight}
                    </Text>
                    <Text variant="caption" tone="secondary">
                      吨
                    </Text>
                  </View>
                </View>
              </React.Fragment>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

export interface MaterialStatsDayCardsProps {
  groups: MaterialStatsDayGroup[];
  showParty: boolean;
  showMaterial?: boolean;
  onOpenTicket?: (record: MaterialStatsDisplayRecord) => void;
}

export function MaterialStatsDayCards({
  groups,
  showParty,
  showMaterial = false,
  onOpenTicket,
}: MaterialStatsDayCardsProps) {
  const colors = useThemeColors();
  return (
    <View className="gap-3">
      {groups.map((group) => (
        <View
          key={group.date}
          className="overflow-hidden rounded-xl border border-border bg-surface"
        >
          <View className="flex-row items-center justify-between gap-3 bg-surface-secondary px-4 py-3">
            <Text variant="body-sm" className="font-semibold">
              {group.label}
            </Text>
            <Text variant="caption" tone="secondary" tabular>
              {group.records.length} 车 · {group.total} 吨
            </Text>
          </View>

          {group.records.map((record, index) => {
            const secondary = showParty ? record.customer : '';
            return (
              <React.Fragment key={record.ticketNo}>
                {index > 0 ? <Separator className="mx-4" /> : null}
                <Pressable
                  onPress={onOpenTicket ? () => onOpenTicket(record) : undefined}
                  disabled={!onOpenTicket}
                  accessibilityRole={onOpenTicket ? 'button' : undefined}
                  accessibilityLabel={
                    onOpenTicket
                      ? `查看过磅单 ${record.ticketNo} ${record.plate}`
                      : undefined
                  }
                  className={cn(
                    'flex-row items-start gap-3 px-4 py-3',
                    onOpenTicket && 'active:bg-surface-secondary',
                  )}
                >
                  <Text
                    variant="caption"
                    tone="tertiary"
                    tabular
                    className="w-10 pt-0.5"
                  >
                    {record.time}
                  </Text>

                  <View className="flex-1">
                    <View className="flex-row items-baseline justify-between gap-3">
                      <Text variant="body-strong" tabular>
                        {record.plate}
                      </Text>
                      <View className="flex-row items-baseline gap-1">
                        <Text variant="title-sm" tabular className="font-bold">
                          {record.weight}
                        </Text>
                        <Text variant="caption" tone="secondary">
                          吨
                        </Text>
                      </View>
                    </View>

                    {secondary || (showMaterial && record.materialName) || onOpenTicket ? (
                      <View className="mt-1 flex-row items-center gap-2">
                        {showMaterial && record.materialName ? (
                          <View className="rounded bg-surface-secondary px-2 py-1">
                            <Text variant="caption" tone="secondary" numberOfLines={1}>
                              {record.materialName}
                              {record.direction
                                ? ` · ${record.direction === 'inbound' ? '入库' : '出库'}`
                                : ''}
                            </Text>
                          </View>
                        ) : null}
                        {secondary ? (
                          <Text
                            variant="body-sm"
                            tone="secondary"
                            className="flex-1"
                            numberOfLines={1}
                          >
                            {secondary}
                          </Text>
                        ) : (
                          <View className="flex-1" />
                        )}
                        {onOpenTicket ? (
                          <View className="flex-row items-center gap-1 rounded-full bg-brand-subtle px-2 py-1">
                            <FileText size={11} color={colors.brandText} />
                            <Text variant="caption" tone="brand" className="font-semibold">
                              磅单
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              </React.Fragment>
            );
          })}
        </View>
      ))}
    </View>
  );
}
