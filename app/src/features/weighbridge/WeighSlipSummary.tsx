import React from 'react';
import { View } from 'react-native';
import { cn, Text } from '@/components/ui';
import { MetricSummaryStrip, SectionCard } from '@/components/shared';
import { useThemeColors } from '@/design-system';

export interface WeighSlipSummaryProps {
  label: string;
  totalTons: string;
  validCount: number;
  inboundTons: string;
  outboundTons: string;
  loading?: boolean;
  tone?: 'surface' | 'navy';
}

function SummarySkeleton() {
  return (
    <SectionCard className="mb-3">
      <View className="items-center gap-2">
        <View className="h-3.5 w-24 rounded bg-surface-secondary" />
        <View className="h-8 w-32 rounded bg-surface-secondary" />
      </View>
      <View className="mt-3 flex-row border-t border-border/60 pt-3">
        {[0, 1, 2].map((index) => (
          <View
            key={index}
            className={cn(
              'flex-1 items-center gap-1.5 px-1.5',
              index > 0 && 'border-l border-border/60',
            )}
          >
            <View className="h-3 w-12 rounded bg-surface-secondary" />
            <View className="h-4 w-16 rounded bg-surface-secondary" />
          </View>
        ))}
      </View>
    </SectionCard>
  );
}

export function WeighSlipSummary({
  label,
  totalTons,
  validCount,
  inboundTons,
  outboundTons,
  loading = false,
  tone = 'surface',
}: WeighSlipSummaryProps) {
  const colors = useThemeColors();
  if (loading) return <SummarySkeleton />;

  const metrics = [
    { key: 'count', label: '有效车次', value: `${validCount} 车` },
    { key: 'inbound', label: '入厂净重', value: `${inboundTons} 吨` },
    { key: 'outbound', label: '出厂净重', value: `${outboundTons} 吨` },
  ] as const;

  if (tone === 'navy') {
    return (
      <View className="gap-2">
        <View className="flex-row items-baseline justify-between px-1">
          <Text variant="caption" style={{ color: colors.onNavySecondary }}>
            {label}
          </Text>
          <View className="flex-row items-baseline gap-1">
            <Text
              variant="title-lg"
              tabular
              className="font-bold"
              style={{ color: colors.champagne }}
            >
              {totalTons}
            </Text>
            <Text variant="caption" style={{ color: colors.onNavySecondary }}>
              吨
            </Text>
          </View>
        </View>
        <MetricSummaryStrip tone="navy" items={metrics} />
      </View>
    );
  }

  return (
    <SectionCard className="mb-3" contentPadding="md">
      <View className="items-center">
        <Text variant="caption" tone="secondary" maxFontSizeMultiplier={1.3}>
          {label}
        </Text>
        <View className="mt-0.5 flex-row items-baseline justify-center gap-1">
          <Text
            variant="display"
            tone="brand"
            tabular
            maxFontSizeMultiplier={1.3}
            className="font-bold"
          >
            {totalTons}
          </Text>
          <Text variant="body-sm" tone="secondary" maxFontSizeMultiplier={1.3}>
            吨
          </Text>
        </View>
      </View>

      <View className="mt-3 border-t border-border/60 pt-2">
        <MetricSummaryStrip
          tone="surface"
          items={metrics}
          className="rounded-none bg-transparent py-1 shadow-none dark:border-0"
        />
      </View>
    </SectionCard>
  );
}
