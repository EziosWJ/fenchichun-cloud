import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import { SectionHeader } from '@/components/shared';
import { groupLinesByDayAndPrice, money, tons } from './format';
import type { Ticket } from './types';

export interface SettlementBreakdownProps {
  rows: Ticket[];
  title?: string;
  showTotalHeader?: boolean;
  defaultExpanded?: boolean;
  flat?: boolean;
  collapsible?: boolean;
  onPressTicket?: (ticket: Ticket) => void;
}

function TicketRow({
  ticket,
  onPress,
}: {
  ticket: Ticket;
  onPress?: (ticket: Ticket) => void;
}) {
  const c = useThemeColors();
  const content = (
    <>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="body-sm" className="font-medium" tabular numberOfLines={1}>
          {ticket.plate}
        </Text>
        <Text variant="caption" tone="secondary" tabular numberOfLines={1}>
          {[ticket.number, ticket.site].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View className="flex-none flex-row items-center gap-1.5">
        <View className="items-end gap-0.5">
          <Text variant="body-sm" className="font-medium" tabular>
            {ticket.cents > 0 ? money(ticket.amount) : '—'}
          </Text>
          <Text variant="caption" tone="secondary" tabular>
            {tons(ticket.kg)}
          </Text>
        </View>
        {onPress ? <ChevronRight size={16} color={c.foregroundTertiary} /> : null}
      </View>
    </>
  );

  if (!onPress) {
    return (
      <View className="flex-row items-center justify-between gap-3 py-2">{content}</View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`查看磅单 ${ticket.number || ticket.plate}`}
      onPress={() => onPress(ticket)}
      className="min-h-[48px] flex-row items-center justify-between gap-3 py-2.5 active:bg-surface-secondary"
    >
      {content}
    </Pressable>
  );
}

export function SettlementBreakdown({
  rows,
  title = '日期 / 单价小计',
  showTotalHeader = false,
  defaultExpanded = false,
  flat = false,
  collapsible = true,
  onPressTicket,
}: SettlementBreakdownProps) {
  const c = useThemeColors();
  const segments = useMemo(() => groupLinesByDayAndPrice(rows), [rows]);
  const totalKg = useMemo(() => rows.reduce((n, t) => n + t.kg, 0), [rows]);
  const totalAmount = useMemo(() => rows.reduce((n, t) => n + t.amount, 0), [rows]);
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});

  const allExpanded =
    segments.length > 0 && segments.every((seg) => expandedMap[seg.key] ?? defaultExpanded);

  const toggleAll = () => {
    const next = !allExpanded;
    const map: Record<string, boolean> = {};
    for (const seg of segments) map[seg.key] = next;
    setExpandedMap(map);
  };

  const toggleOne = (key: string) => {
    setExpandedMap((prev) => ({ ...prev, [key]: !(prev[key] ?? defaultExpanded) }));
  };

  const segmentList = (
    <View>
      {segments.map((seg, segIndex) => {
        const expanded = collapsible ? (expandedMap[seg.key] ?? defaultExpanded) : true;
        const segmentLabel = `${seg.day} · ${seg.cents > 0 ? `${money(seg.cents)}/吨` : '待定价'}`;
        return (
          <View key={seg.key}>
            {segIndex > 0 ? <Separator /> : null}
            {collapsible ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                onPress={() => toggleOne(seg.key)}
                className="flex-row items-center justify-between gap-3 py-2.5 active:bg-surface-secondary"
              >
                <View className="flex-1 gap-0.5">
                  <Text variant="body-strong" tabular>
                    {segmentLabel}
                  </Text>
                  <Text variant="caption" tone="secondary" tabular>
                    {seg.count} 车 · {tons(seg.totalKg)}
                  </Text>
                </View>
                <View className="flex-row items-center gap-1.5">
                  <Text variant="body-strong" tabular>
                    {seg.cents > 0 ? money(seg.totalAmount) : '—'}
                  </Text>
                  {expanded ? (
                    <ChevronUp size={16} color={c.foregroundTertiary} />
                  ) : (
                    <ChevronDown size={16} color={c.foregroundTertiary} />
                  )}
                </View>
              </Pressable>
            ) : (
              <View className="flex-row flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-2.5 pb-1.5">
                <Text variant="body-sm" className="font-medium" tabular>
                  {segmentLabel}
                </Text>
                <Text variant="caption" tone="secondary" tabular>
                  {seg.count} 车 · {tons(seg.totalKg)}
                </Text>
              </View>
            )}

            {expanded ? (
              <View className={collapsible ? 'mb-2.5 rounded-xl bg-surface-secondary px-3 py-1' : 'pb-2'}>
                {seg.tickets.map((t, rowIndex) => (
                  <React.Fragment key={t.id}>
                    {rowIndex > 0 ? <Separator /> : null}
                    <TicketRow ticket={t} onPress={onPressTicket} />
                  </React.Fragment>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );

  const toggleAction =
    collapsible && segments.length > 0 ? (
      <Pressable
        accessibilityRole="button"
        onPress={toggleAll}
        className="py-1 active:opacity-60"
      >
        <Text variant="body-sm" tone="brand">
          {allExpanded ? '收起明细' : '展开明细'}
        </Text>
      </Pressable>
    ) : undefined;

  if (showTotalHeader) {
    return (
      <View
        className={
          flat
            ? 'gap-3 bg-surface px-4 py-4'
            : 'gap-3 rounded-2xl bg-surface p-4 shadow-sm dark:border dark:border-border/60 dark:shadow-none'
        }
      >
        <View className="flex-row items-baseline justify-between gap-2">
          <View className="gap-0.5">
            <Text variant="caption" tone="secondary">
              结算金额
            </Text>
            <Text tabular variant="display">
              {money(totalAmount)}
            </Text>
          </View>
          <View className="items-end gap-0.5">
            <Text variant="body-sm" tone="secondary" tabular>
              {rows.length} 车 · {tons(totalKg)}
            </Text>
            {segments.length > 1 ? (
              <Text variant="caption" tone="secondary" tabular>
                {segments.length} 个日期/单价分段
              </Text>
            ) : null}
          </View>
        </View>

        {segments.length > 0 ? (
          <>
            <Separator />
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="body-strong">{title}</Text>
              {toggleAction}
            </View>
            {segmentList}
          </>
        ) : null}
      </View>
    );
  }

  return (
    <View className="gap-2">
      {title || toggleAction ? (
        <SectionHeader title={title} className="mb-0" action={toggleAction} />
      ) : null}
      <View className={flat ? undefined : 'rounded-2xl bg-surface px-4 shadow-sm dark:border dark:border-border/60 dark:shadow-none'}>
        {segmentList}
      </View>
    </View>
  );
}
