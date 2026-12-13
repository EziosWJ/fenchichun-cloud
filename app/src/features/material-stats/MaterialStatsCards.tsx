import React from 'react';
import { Pressable, View } from 'react-native';
import { FileText } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';
import type {
  MaterialDirection,
  MaterialStatsDayGroup,
  MaterialStatsDisplayRecord,
} from './types';
import { formatMaterialTonnes } from './utils';

function DirectionPill({ direction }: { direction?: MaterialDirection }) {
  if (!direction) return null;
  const inbound = direction === 'inbound';
  return (
    <View
      className={cn(
        'rounded-full px-2 py-0.5',
        inbound ? 'bg-success-subtle' : 'bg-warning-subtle',
      )}
    >
      <Text
        variant="caption"
        tone={inbound ? 'success' : 'warning'}
        className="font-semibold"
      >
        {inbound ? '入库' : '出库'}
      </Text>
    </View>
  );
}

/** 每日分组表头按方向分别展示车次与吨数。 */
function DayFlowSummary({
  group,
  showInbound,
  showOutbound,
}: {
  group: MaterialStatsDayGroup;
  showInbound: boolean;
  showOutbound: boolean;
}) {
  const parts: string[] = [];
  if (showInbound) {
    parts.push(
      `入库 ${group.inbound.count} 车 · ${formatMaterialTonnes(group.inbound.tonnes)} 吨`,
    );
  }
  if (showOutbound) {
    parts.push(
      `出库 ${group.outbound.count} 车 · ${formatMaterialTonnes(group.outbound.tonnes)} 吨`,
    );
  }
  if (parts.length === 0) return null;
  return (
    <Text variant="caption" tone="secondary" tabular className="flex-1 text-right">
      {parts.join(' | ')}
    </Text>
  );
}

export interface MaterialStatsClassicGroupsProps {
  groups: MaterialStatsDayGroup[];
  showParty: boolean;
  showInbound: boolean;
  showOutbound: boolean;
  direction?: MaterialDirection;
}

export function MaterialStatsClassicGroups({
  groups,
  showParty,
  showInbound,
  showOutbound,
  direction,
}: MaterialStatsClassicGroupsProps) {
  return (
    <View className="gap-4">
      {groups.map((group) => (
        <View key={group.date}>
          <View className="mb-2 flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
            <Text variant="caption" tone="secondary" className="font-medium">
              {group.label}
            </Text>
            <DayFlowSummary
              group={group}
              showInbound={showInbound}
              showOutbound={showOutbound}
            />
          </View>
          <View className="overflow-hidden rounded-2xl border border-border bg-surface">
            {group.records.map((record, index) => {
              const recordDirection = record.direction ?? direction;
              return (
                <React.Fragment key={`${record.siteCode ?? ''}:${record.ticketNo}`}>
                  {index > 0 ? <Separator /> : null}
                  <View className="flex-row items-center justify-between gap-3 px-4 py-3">
                    <View className="flex-1">
                      <View className="flex-row items-center gap-2.5">
                        <Text variant="caption" tone="secondary" tabular>
                          {record.time}
                        </Text>
                        <DirectionPill direction={recordDirection} />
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
              );
            })}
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
  showInbound: boolean;
  showOutbound: boolean;
  direction?: MaterialDirection;
  onOpenTicket?: (record: MaterialStatsDisplayRecord) => void;
}

export function MaterialStatsDayCards({
  groups,
  showParty,
  showMaterial = false,
  showInbound,
  showOutbound,
  direction,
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
          <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-surface-secondary px-4 py-3">
            <Text variant="body-sm" className="font-semibold">
              {group.label}
            </Text>
            <DayFlowSummary
              group={group}
              showInbound={showInbound}
              showOutbound={showOutbound}
            />
          </View>

          {group.records.map((record, index) => {
            const secondary = showParty ? record.customer : '';
            const recordDirection = record.direction ?? direction;
            return (
              <React.Fragment key={`${record.siteCode ?? ''}:${record.ticketNo}`}>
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
                      <View className="flex-row items-center gap-2">
                        <DirectionPill direction={recordDirection} />
                        <Text variant="body-strong" tabular>
                          {record.plate}
                        </Text>
                      </View>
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
