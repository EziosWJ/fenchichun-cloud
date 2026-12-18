import React from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useBreakpoint, useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import { MetricSummaryStrip } from './MetricSummaryStrip';

export interface DetailHeroMetric {
  label: string;
  value: string;
  tone?: 'default' | 'accent' | 'danger';
}

export interface DetailHeroProps {
  /** 对象副标（如单号 · 费用类型 / 厂区 · 粮种） */
  eyebrow?: string;
  /** 主对象名称（收款方 / 车牌号） */
  title: string;
  /** 核心等宽高亮值（如 ¥ 12,500.00 或 34.28 吨） */
  primaryValue?: string;
  primaryLabel?: string;
  /** 暗底毛玻璃状态徽章或自定义状态区 */
  statusSlot?: React.ReactNode;
  /** 2~4 项横排毛玻璃指标条（带竖向细分割线） */
  metrics?: readonly DetailHeroMetric[];
  /** 风险警示横条（如超额说明、异常提示） */
  alertText?: string;
  children?: React.ReactNode;
}

/**
 * 核心单据详情页顶部紧凑深藏青摘要头（方向 2，无山水插画）：
 * 配合 ScreenScaffold branded + header={<PageHeader variant="sticky" tone="navy" />} 使用，
 * 下方正文通过圆角暖白抽屉轻微上叠。
 */
export function DetailHero({
  eyebrow,
  title,
  primaryValue,
  primaryLabel,
  statusSlot,
  metrics,
  alertText,
  children,
}: DetailHeroProps) {
  const { isCompact, isMedium } = useBreakpoint();
  const c = useThemeColors();

  return (
    <View
      className={cn(
        'overflow-hidden pb-8 pt-2',
        isCompact ? '-mx-4 px-5' : isMedium ? '-mx-6 px-6' : '-mx-8 px-8',
      )}
      style={{ backgroundColor: c.navy }}
    >
      <View
        pointerEvents="none"
        className="absolute inset-0"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="detailHeroSky" x1="0" y1="0" x2="100%" y2="85%">
              <Stop stopColor={c.heroStart} offset="0" />
              <Stop stopColor={c.heroEnd} offset="1" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#detailHeroSky)" />
        </Svg>
      </View>

      <View className="gap-2.5">
        {eyebrow ? (
          <Text variant="caption" tabular style={{ color: c.onNavySecondary }}>
            {eyebrow}
          </Text>
        ) : null}

        <View className="flex-row items-start justify-between gap-3">
          <View className="min-w-0 flex-1 gap-1.5">
            <Text variant="title" className="font-bold" style={{ color: c.onNavy }}>
              {title}
            </Text>
            {statusSlot ? <View className="flex-row flex-wrap items-center gap-1.5">{statusSlot}</View> : null}
          </View>
          {primaryValue ? (
            <View className="items-end">
              {primaryLabel ? (
                <Text variant="caption" style={{ color: c.onNavySecondary }}>
                  {primaryLabel}
                </Text>
              ) : null}
              <Text variant="title-lg" tabular className="font-bold" style={{ color: c.champagne }}>
                {primaryValue}
              </Text>
            </View>
          ) : null}
        </View>

        {alertText ? (
          <View className="rounded-xl bg-danger/25 px-3 py-2">
            <Text variant="caption" style={{ color: c.onNavy }}>
              {alertText}
            </Text>
          </View>
        ) : null}

        {metrics && metrics.length > 0 ? (
          <MetricSummaryStrip tone="navy" items={metrics} className="mt-1" />
        ) : null}

        {children}
      </View>
    </View>
  );
}
