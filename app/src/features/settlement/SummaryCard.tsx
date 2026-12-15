import React from 'react';
import { Pressable, View } from 'react-native';
import { AlertTriangle, ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import { StatusBadge } from '@/components/shared';
import { money, tons } from './format';
import type { Summary } from './types';

export interface SummaryCardProps {
  summary: Summary;
  days?: number;
  unpricedCount?: number;
  title?: string;
  onPressOverdue?: () => void;
}

function MetricCell({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'default' | 'success';
}) {
  return (
    <View className="w-1/2 py-1.5 pr-2">
      <Text variant="caption" tone="secondary">
        {label}
      </Text>
      <Text variant="body-strong" tone={tone} tabular className="mt-0.5">
        {value}
      </Text>
      {sub ? (
        <Text variant="caption" tone="secondary" tabular>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

export function SummaryCard({
  summary,
  days,
  unpricedCount,
  title,
  onPressOverdue,
}: SummaryCardProps) {
  const c = useThemeColors();
  const overdueContent = (
    <>
      <View className="flex-1 flex-row items-center gap-2">
        <AlertTriangle size={16} color={c.dangerForeground} />
        <Text variant="body-sm" tone="danger" tabular className="flex-1">
          逾期 {tons(summary.overdueKg)} · {money(summary.overdue)}
          {days ? ` · 账期 ${days} 天` : ''}
        </Text>
      </View>
      {onPressOverdue ? <ChevronRight size={16} color={c.dangerForeground} /> : null}
    </>
  );

  return (
    <View className="gap-3 rounded-2xl border border-border bg-surface p-4">
      <View className="gap-1">
        {title ? (
          <Text variant="body-strong" className="mb-0.5">
            {title}
          </Text>
        ) : null}
        <Text variant="caption" tone="secondary">
          待付款
        </Text>
        <View className="flex-row items-baseline justify-between gap-2">
          <Text variant="title-lg" tabular>
            {money(summary.open)}
          </Text>
          <Text variant="body-sm" tone="secondary" tabular>
            {summary.count} 车 · {tons(summary.kg)}
          </Text>
        </View>
      </View>

      {summary.overdue > 0 ? (
        onPressOverdue ? (
          <Pressable
            accessibilityRole="button"
            onPress={onPressOverdue}
            className="flex-row items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-subtle px-3 py-2.5 active:opacity-80"
          >
            {overdueContent}
          </Pressable>
        ) : (
          <View className="flex-row items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-subtle px-3 py-2.5">
            {overdueContent}
          </View>
        )
      ) : null}

      <Separator />

      <View className="flex-row flex-wrap">
        <MetricCell
          label="实际到账"
          value={money(summary.received)}
          tone="success"
        />
        <MetricCell
          label="待确认"
          value={money(summary.pending)}
          sub={tons(summary.pendingKg)}
        />
        <MetricCell
          label="已结清"
          value={money(summary.paid)}
          sub={tons(summary.paidKg)}
        />
        <MetricCell
          label="待定价"
          value={tons(summary.unpriced)}
          sub={unpricedCount ? `${unpricedCount} 车` : undefined}
        />
      </View>
    </View>
  );
}

export function CustomerSummaryRow({
  summary,
  onPress,
}: {
  summary: Summary;
  onPress: () => void;
}) {
  const c = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="gap-1.5 py-3.5 active:bg-surface-secondary"
    >
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 flex-row flex-wrap items-center gap-2">
          <Text variant="body-strong" numberOfLines={1}>
            {summary.name}
          </Text>
          {summary.overdue > 0 ? <StatusBadge label="有逾期" tone="danger" /> : null}
        </View>
        <View className="flex-row items-center gap-1">
          <Text
            variant="body-strong"
            tone={summary.open > 0 ? 'brand' : 'secondary'}
            tabular
          >
            待付 {money(summary.open)}
          </Text>
          <ChevronRight size={16} color={c.foregroundTertiary} />
        </View>
      </View>
      <Text variant="caption" tone="secondary" tabular>
        {summary.count} 车 · {tons(summary.kg)} · 待确认 {money(summary.pending)} · 已结清{' '}
        {money(summary.paid)}
      </Text>
    </Pressable>
  );
}
