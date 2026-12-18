import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';
import { StatusBadge, type StatusBadgeProps } from './StatusBadge';

export interface RecordRowProps {
  /** 可选左侧业务色块图标（与首页 ActionRow 视觉同源） */
  icon?: LucideIcon;
  iconColor?: string;
  /** 主标识（车牌号 / 收款方 / 业务对象） */
  title: string;
  /** 标题旁紧跟的 1 个主状态柔和徽章 */
  badge?: { label: string; tone?: StatusBadgeProps['tone'] };
  /** 仅存在异常（欠票 / 超额 / 拒收）时补充的警示徽章 */
  alertBadge?: { label: string; tone?: 'danger' | 'warning' };
  /** 右上角高亮业务主值（金额 / 吨数，自动 tabular-nums） */
  primaryValue?: string;
  primaryValueTone?: 'default' | 'brand' | 'danger' | 'success';
  /** 第二行主摘要 */
  subtitle?: string;
  /** 第三行低调元信息（单号 / 时间 / 厂区等） */
  meta?: string;
  /** 元信息右侧辅助文本（如时间） */
  metaRight?: string;
  /** 自定义扩展区（如 StepDots 连线步骤条或单行次操作） */
  footer?: React.ReactNode;
  onPress?: () => void;
  showChevron?: boolean;
  className?: string;
}

/**
 * 业务单据统一列表行：
 * 支持左侧柔和业务色块图标（延续首页 ActionRow 质感），
 * 左上主标识 + 最多 1 个主状态柔和徽章，右上高亮等宽主值，搭配紧凑副信息与连线进度。
 */
export function RecordRow({
  icon: Icon,
  iconColor,
  title,
  badge,
  alertBadge,
  primaryValue,
  primaryValueTone = 'default',
  subtitle,
  meta,
  metaRight,
  footer,
  onPress,
  showChevron = true,
  className,
}: RecordRowProps) {
  const colors = useThemeColors();
  const resolvedIconColor = iconColor ?? colors.moduleFinance;

  const content = (
    <View className={cn('flex-row items-start gap-3 px-4 py-3.5', className)}>
      {Icon ? (
        <View
          className="mt-0.5 h-10 w-10 items-center justify-center rounded-xl"
          style={{ backgroundColor: `${resolvedIconColor}1f` }}
        >
          <Icon size={20} color={resolvedIconColor} />
        </View>
      ) : null}

      <View className="min-w-0 flex-1 gap-1.5">
        <View className="flex-row items-center justify-between gap-2">
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
            <Text variant="body-strong" tabular numberOfLines={1} className="font-semibold">
              {title}
            </Text>
            {badge ? <StatusBadge label={badge.label} tone={badge.tone} /> : null}
            {alertBadge ? (
              <StatusBadge label={alertBadge.label} tone={alertBadge.tone ?? 'danger'} />
            ) : null}
          </View>

          <View className="flex-row items-center gap-1">
            {primaryValue ? (
              <Text variant="title-sm" tabular tone={primaryValueTone} className="font-semibold">
                {primaryValue}
              </Text>
            ) : null}
            {onPress && showChevron ? (
              <ChevronRight size={16} color={colors.foregroundTertiary} />
            ) : null}
          </View>
        </View>

        {subtitle ? (
          <Text variant="body-sm" tone="secondary" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}

        {footer}

        {meta || metaRight ? (
          <View className="flex-row items-center justify-between gap-2 pt-0.5">
            <Text variant="caption" tone="tertiary" tabular numberOfLines={1} className="flex-1">
              {meta ?? ''}
            </Text>
            {metaRight ? (
              <Text variant="caption" tone="tertiary" tabular>
                {metaRight}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );

  if (!onPress) return content;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className="active:bg-surface-secondary"
    >
      {content}
    </Pressable>
  );
}
