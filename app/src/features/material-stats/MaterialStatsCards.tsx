import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight, FileText } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';
import { SectionCard, StatusBadge } from '@/components/shared';
import type {
  MaterialDirection,
  MaterialStatsDayGroup,
  MaterialStatsDisplayRecord,
} from './types';
import { formatMaterialTonnes } from './utils';

function DirectionBadge({ direction }: { direction?: MaterialDirection }) {
  if (!direction) return null;
  const inbound = direction === 'inbound';
  return <StatusBadge label={inbound ? '入库' : '出库'} tone={inbound ? 'success' : 'warning'} />;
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
    <Text variant="caption" tone="secondary" tabular className="flex-1 text-right font-medium">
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
    <View className="gap-3">
      {groups.map((group) => (
        <SectionCard key={group.date} contentPadding="none">
          <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-surface-secondary/70 px-4 py-2.5">
            <Text variant="body-sm" tabular className="font-semibold">
              {group.label}
            </Text>
            <DayFlowSummary
              group={group}
              showInbound={showInbound}
              showOutbound={showOutbound}
            />
          </View>
          {group.records.map((record, index) => {
            const recordDirection = record.direction ?? direction;
            return (
              <React.Fragment key={`${record.siteCode ?? ''}:${record.ticketNo}`}>
                {index > 0 ? <Separator /> : null}
                <View className="flex-row items-center justify-between gap-3 px-4 py-3.5">
                  <View className="min-w-0 flex-1">
                    <View className="flex-row items-center gap-2">
                      <Text variant="caption" tone="tertiary" tabular>
                        {record.time}
                      </Text>
                      <DirectionBadge direction={recordDirection} />
                      <Text variant="body-strong" tabular className="font-semibold">
                        {record.plate}
                      </Text>
                    </View>
                    {showParty ? (
                      <Text
                        variant="caption"
                        tone="secondary"
                        className="mt-1"
                        numberOfLines={1}
                      >
                        {record.customer}
                      </Text>
                    ) : null}
                  </View>
                  <View className="flex-row items-baseline gap-1">
                    <Text variant="title-sm" tabular className="font-semibold">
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
        </SectionCard>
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
        <SectionCard key={group.date} contentPadding="none">
          <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-surface-secondary/70 px-4 py-2.5">
            <Text variant="body-sm" tabular className="font-semibold">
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
                {index > 0 ? <Separator /> : null}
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
                    'flex-row items-start gap-3 px-4 py-3.5',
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

                  <View className="min-w-0 flex-1 gap-1.5">
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                        <DirectionBadge direction={recordDirection} />
                        <Text
                          variant="body-strong"
                          tabular
                          className="font-semibold"
                          numberOfLines={1}
                        >
                          {record.plate}
                        </Text>
                      </View>
                      <View className="flex-none flex-row items-center gap-1">
                        <View className="flex-row items-baseline gap-0.5">
                          <Text variant="title-sm" tabular className="font-semibold">
                            {record.weight}
                          </Text>
                          <Text variant="caption" tone="secondary">
                            吨
                          </Text>
                        </View>
                        {onOpenTicket ? (
                          <ChevronRight size={15} color={colors.foregroundTertiary} />
                        ) : null}
                      </View>
                    </View>

                    {secondary || (showMaterial && record.materialName) || onOpenTicket ? (
                      <View className="flex-row items-center gap-2">
                        {showMaterial && record.materialName ? (
                          <View className="rounded-md bg-surface-secondary px-2 py-0.5">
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
                          <View className="flex-row items-center gap-1 rounded-full bg-brand-subtle px-2 py-0.5">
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
        </SectionCard>
      ))}
    </View>
  );
}
