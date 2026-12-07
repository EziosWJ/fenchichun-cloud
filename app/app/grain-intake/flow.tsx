import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlertCircle, Check, Circle } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Separator, Text } from '@/components/ui';
import {
  PageHeader,
  ScreenScaffold,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { ConfirmDialog, OfflineBanner } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type FlowScenario = 'normal' | 'rejected';

interface FlowStep {
  key: string;
  title: string;
  status: 'done' | 'current' | 'pending' | 'rejected';
  actor?: string;
  time?: string;
  detail: string;
}

const NORMAL_STEPS_BASE: FlowStep[] = [
  {
    key: 'register',
    title: '入厂登记',
    status: 'done',
    actor: '门卫 李建国',
    time: '10:15',
    detail: '已登记本趟流转单（化验检验方式）',
  },
  {
    key: 'lab',
    title: '化验录入',
    status: 'done',
    actor: '化验室 王敏',
    time: '10:42',
    detail: '水分 13.8% · 容量达标 · 结论：接收',
  },
  {
    key: 'first-weigh',
    title: '首磅称重',
    status: 'done',
    actor: '一厂磅房',
    time: '11:05',
    detail: '首磅毛重 48.20 吨（待回磅任务已生成）',
  },
  {
    key: 'unload',
    title: '卸粮确认',
    status: 'current',
    detail: '请现场确认卸粮粮仓并标记卸粮完成',
  },
  {
    key: 'second-weigh',
    title: '回磅关联',
    status: 'pending',
    detail: '卸完空车回磅并自动关联正式磅单',
  },
  {
    key: 'permit',
    title: '出门证审批',
    status: 'pending',
    detail: '库管核对有效磅单后开具并审批出门证',
  },
  {
    key: 'exit',
    title: '确认出厂',
    status: 'pending',
    detail: '门卫核验出门证后登记实际放行',
  },
];

const REJECTED_STEPS: FlowStep[] = [
  {
    key: 'register',
    title: '入厂登记',
    status: 'done',
    actor: '门卫 李建国',
    time: '09:10',
    detail: '已登记本趟流转单（化验检验方式）',
  },
  {
    key: 'lab',
    title: '化验拒收',
    status: 'rejected',
    actor: '化验室 王敏',
    time: '09:38',
    detail: '实测水分 17.6%（超过标准上限 14.5%），已出具拒收化验单',
  },
  {
    key: 'exit',
    title: '拒收退厂',
    status: 'current',
    detail: '无需卸粮与开具出门证，门卫凭有效拒收化验单核验退厂',
  },
];

export default function GrainIntakeFlowScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();

  const [scenario, setScenario] = useState<FlowScenario>('normal');
  const [unloadConfirmed, setUnloadConfirmed] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const steps: FlowStep[] =
    scenario === 'rejected'
      ? REJECTED_STEPS
      : NORMAL_STEPS_BASE.map((step) => {
          if (!unloadConfirmed) return step;
          if (step.key === 'unload') {
            return {
              ...step,
              status: 'done',
              actor: '库管 张海涛',
              time: '刚刚',
              detail: '已确认卸入 3 号红高粱平房仓',
            };
          }
          if (step.key === 'second-weigh') {
            return { ...step, status: 'current', detail: '已通知司机前往一厂地磅回磅称皮重' };
          }
          return step;
        });

  const doneCount = steps.filter((s) => s.status === 'done').length;
  const progressPercent = Math.round((doneCount / steps.length) * 100);

  return (
    <ScreenScaffold
      scroll
      maxWidth="form"
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="原粮入厂流转"
        subtitle="按本趟流转单实时查看化验、过磅与放行进度"
        onBack={() => router.back()}
      />

      <View className="mb-4 flex-row rounded-xl border border-border bg-surface-secondary p-1">
        <Pressable
          onPress={() => setScenario('normal')}
          accessibilityRole="button"
          className={cn(
            'min-h-[40px] flex-1 items-center justify-center rounded-lg px-2 py-1.5',
            scenario === 'normal' ? 'border border-border bg-surface' : 'bg-transparent',
          )}
        >
          <Text
            variant="body-sm"
            tone={scenario === 'normal' ? 'brand' : 'secondary'}
            className={scenario === 'normal' ? 'font-semibold' : 'font-normal'}
          >
            正常入厂单
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setScenario('rejected')}
          accessibilityRole="button"
          className={cn(
            'min-h-[40px] flex-1 items-center justify-center rounded-lg px-2 py-1.5',
            scenario === 'rejected' ? 'border border-border bg-surface' : 'bg-transparent',
          )}
        >
          <Text
            variant="body-sm"
            tone={scenario === 'rejected' ? 'danger' : 'secondary'}
            className={scenario === 'rejected' ? 'font-semibold' : 'font-normal'}
          >
            化验拒收退厂
          </Text>
        </Pressable>
      </View>

      <View className="mb-6 rounded-xl border border-border bg-surface p-4">
        <View className="flex-row items-center justify-between gap-2">
          <View>
            <Text variant="title-sm" tabular>
              {scenario === 'normal' ? '晋J·88321' : '晋K·40912'}
            </Text>
            <Text variant="body-sm" tone="secondary" className="mt-0.5">
              {scenario === 'normal'
                ? '红高粱 · 晋中丰源粮行 · 一厂 3 号仓'
                : '小麦 · 汾阳恒昌农副 · 一厂'}
            </Text>
          </View>
          <StatusBadge
            label={
              scenario === 'rejected'
                ? '化验拒收'
                : unloadConfirmed
                  ? '待回磅'
                  : '待卸粮确认'
            }
            tone={scenario === 'rejected' ? 'danger' : unloadConfirmed ? 'info' : 'warning'}
          />
        </View>

        <Separator className="my-3.5" />

        <View className="flex-row items-center justify-between">
          <Text variant="caption" tone="secondary">
            当前流转进度
          </Text>
          <Text variant="caption" tabular className="font-semibold">
            已完成 {doneCount} / {steps.length} 步（{progressPercent}%）
          </Text>
        </View>
        <View className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-secondary">
          <View
            className={cn(
              'h-full rounded-full',
              scenario === 'rejected' ? 'bg-danger' : 'bg-brand',
            )}
            style={{ width: `${progressPercent}%` }}
          />
        </View>
      </View>

      <SectionHeader title="流转节点" />
      <View className="rounded-xl border border-border bg-surface px-4 py-4">
        {steps.map((step, index) => {
          const isLast = index === steps.length - 1;
          return (
            <View key={step.key} className="flex-row gap-3">
              <View className="items-center">
                <View
                  className={cn(
                    'h-7 w-7 items-center justify-center rounded-full border',
                    step.status === 'done'
                      ? 'border-success-border bg-success-subtle'
                      : step.status === 'rejected'
                        ? 'border-danger-border bg-danger-subtle'
                        : step.status === 'current'
                          ? 'border-brand-text bg-brand-subtle'
                          : 'border-border bg-surface-secondary',
                  )}
                >
                  {step.status === 'done' ? (
                    <Check size={15} color={colors.successForeground} />
                  ) : step.status === 'rejected' ? (
                    <AlertCircle size={15} color={colors.dangerForeground} />
                  ) : (
                    <Circle
                      size={10}
                      color={step.status === 'current' ? colors.brandText : colors.foregroundTertiary}
                    />
                  )}
                </View>
                {!isLast ? <View className="my-1 w-[1px] flex-1 bg-border" /> : null}
              </View>

              <View className={cn('flex-1', !isLast && 'pb-5')}>
                <View className="flex-row items-center justify-between gap-2">
                  <Text
                    variant="body-strong"
                    tone={
                      step.status === 'rejected'
                        ? 'danger'
                        : step.status === 'current'
                          ? 'brand'
                          : step.status === 'pending'
                            ? 'secondary'
                            : 'default'
                    }
                  >
                    {step.title}
                  </Text>
                  {step.time ? (
                    <Text variant="caption" tone="tertiary" tabular>
                      {step.time}
                    </Text>
                  ) : null}
                </View>

                <Text variant="body-sm" tone="secondary" className="mt-0.5">
                  {step.detail}
                </Text>

                {step.actor ? (
                  <Text variant="caption" tone="tertiary" className="mt-1">
                    经办人：{step.actor}
                  </Text>
                ) : null}

                {scenario === 'normal' && step.key === 'unload' && !unloadConfirmed ? (
                  <Button
                    label="确认已卸完入 3 号仓"
                    size="sm"
                    onPress={() => setConfirmOpen(true)}
                    className="mt-3 self-start"
                  />
                ) : null}
              </View>
            </View>
          );
        })}
      </View>

      <ConfirmDialog
        visible={confirmOpen}
        title="确认卸粮完成？"
        description="确认后将记录 3 号仓卸粮时间，并通知司机前往一厂地磅回磅。"
        confirmLabel="确认卸完"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          setUnloadConfirmed(true);
        }}
      />
    </ScreenScaffold>
  );
}
