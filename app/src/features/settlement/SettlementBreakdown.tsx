import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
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
}

export function SettlementBreakdown({
  rows,
  title = '日期 / 单价小计',
  showTotalHeader = false,
  defaultExpanded = false,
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
        const expanded = expandedMap[seg.key] ?? defaultExpanded;
        return (
          <View key={seg.key}>
            {segIndex > 0 ? <Separator /> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => toggleOne(seg.key)}
              className="flex-row items-center justify-between gap-3 py-2.5 active:bg-surface-secondary"
            >
              <View className="flex-1 gap-0.5">
                <Text variant="body-strong" tabular>
                  {seg.day} · {seg.cents > 0 ? `${money(seg.cents)}/吨` : '待定价'}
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

            {expanded ? (
              <View className="mb-2.5 rounded-xl bg-surface-secondary px-3 py-1">
                {seg.tickets.map((t, rowIndex) => (
                  <View key={t.id} className="gap-0.5 py-1.5">
                    {rowIndex > 0 ? <Separator className="mb-1.5" /> : null}
                    <View className="flex-row items-center justify-between gap-2">
                      <Text variant="body-sm" className="font-medium" tabular>
                        {t.plate}
                      </Text>
                      <Text variant="body-sm" tabular>
                        {t.cents > 0 ? money(t.amount) : '—'}
                      </Text>
                    </View>
                    <Text variant="caption" tone="secondary" tabular>
                      {t.site ? `${t.site} / ` : ''}
                      {t.number} · {tons(t.kg)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );

  const toggleAction =
    segments.length > 0 ? (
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
      <View className="gap-3 rounded-2xl border border-border bg-surface p-4">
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
      <SectionHeader title={title} className="mb-0" action={toggleAction} />
      <View className="rounded-xl border border-border bg-surface px-3.5">{segmentList}</View>
    </View>
  );
}
