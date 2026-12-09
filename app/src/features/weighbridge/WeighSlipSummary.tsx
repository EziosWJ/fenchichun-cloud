import React from 'react';
import { View } from 'react-native';
import { BarChart3, Package, Scale, Truck } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';

export interface WeighSlipSummaryProps {
  label: string;
  totalTons: string;
  validCount: number;
  inboundTons: string;
  outboundTons: string;
  loading?: boolean;
}

function Metric({
  icon,
  label,
  value,
  unit,
  first = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  unit: string;
  first?: boolean;
}) {
  return (
    <View
      className={`min-w-0 flex-1 items-center px-1.5 ${first ? '' : 'border-l border-border'}`}
    >
      <View className="items-center">{icon}</View>
      <Text
        variant="caption"
        tone="secondary"
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
        className="mt-1 text-center"
      >
        {label}
      </Text>
      <View className="mt-0.5 flex-row items-baseline justify-center gap-0.5">
        <Text
          variant="title-sm"
          tabular
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          className="font-semibold"
        >
          {value}
        </Text>
        <Text variant="caption" tone="secondary" maxFontSizeMultiplier={1.3}>
          {unit}
        </Text>
      </View>
    </View>
  );
}

function SummarySkeleton() {
  return (
    <View className="mb-4 rounded-xl border border-border bg-surface p-4">
      <View className="h-4 w-24 rounded bg-surface-secondary" />
      <View className="mt-2 h-9 w-32 rounded bg-surface-secondary" />
      <View className="mt-3 flex-row border-t border-border pt-3">
        {[0, 1, 2].map((index) => (
          <View
            key={index}
            className={`flex-1 items-center gap-2 px-1.5 ${index > 0 ? 'border-l border-border' : ''}`}
          >
            <View className="h-4 w-4 rounded bg-surface-secondary" />
            <View className="h-3 w-12 rounded bg-surface-secondary" />
            <View className="h-5 w-16 rounded bg-surface-secondary" />
          </View>
        ))}
      </View>
    </View>
  );
}

export function WeighSlipSummary({
  label,
  totalTons,
  validCount,
  inboundTons,
  outboundTons,
  loading = false,
}: WeighSlipSummaryProps) {
  const colors = useThemeColors();
  if (loading) return <SummarySkeleton />;

  return (
    <View className="mb-4 rounded-xl border border-border bg-surface p-4">
      <View className="flex-row items-center justify-center gap-1.5">
        <BarChart3 size={14} strokeWidth={1.8} color={colors.foregroundSecondary} />
        <Text
          variant="caption"
          tone="secondary"
          maxFontSizeMultiplier={1.3}
        >
          {label}
        </Text>
      </View>

      <View className="mt-1 flex-row items-baseline justify-center gap-1">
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

      <View className="mt-3 flex-row border-t border-border pt-3">
        <Metric
          first
          icon={<Truck size={16} strokeWidth={1.8} color={colors.foregroundSecondary} />}
          label="有效车次"
          value={String(validCount)}
          unit="车"
        />
        <Metric
          icon={<Scale size={16} strokeWidth={1.8} color={colors.foregroundSecondary} />}
          label="入厂净重"
          value={inboundTons}
          unit="吨"
        />
        <Metric
          icon={<Package size={16} strokeWidth={1.8} color={colors.foregroundSecondary} />}
          label="出厂净重"
          value={outboundTons}
          unit="吨"
        />
      </View>
    </View>
  );
}
