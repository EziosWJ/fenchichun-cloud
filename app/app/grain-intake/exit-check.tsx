import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, StatusBadge } from '@/components/shared';
import { ConfirmDialog, OfflineBanner } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type ExitScenario = 'pass' | 'hold' | 'reject';

export default function GuardExitCheckScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();

  const [scenario, setScenario] = useState<ExitScenario>('pass');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [completedAction, setCompletedAction] = useState<'pass' | 'reject' | null>(null);

  const handleSelectScenario = (next: ExitScenario) => {
    setScenario(next);
    setCompletedAction(null);
  };

  if (completedAction) {
    const isRejectExit = completedAction === 'reject';
    return (
      <ScreenScaffold maxWidth="form">
        <PageHeader title="出厂核验" onBack={() => router.back()} />
        <View className="flex-1 items-center justify-center py-8">
          <View
            className={cn(
              'h-16 w-16 items-center justify-center rounded-full',
              isRejectExit ? 'bg-danger-subtle' : 'bg-success-subtle',
            )}
          >
            <CheckCircle2
              size={34}
              color={isRejectExit ? colors.dangerForeground : colors.successForeground}
            />
          </View>
          <Text variant="title-sm" className="mt-4">
            {isRejectExit ? '已登记拒收退厂离场' : '已登记确认出厂'}
          </Text>
          <Text variant="body-sm" tone="secondary" className="mt-1.5 text-center">
            {isRejectExit
              ? '晋K·40912 已按拒收化验单完成退厂登记，本趟流转单已完结。'
              : '晋J·62819 已完成门卫放行登记，可以抬杆放行。'}
          </Text>

          <View className="mt-6 w-full max-w-[320px] gap-3">
            <Button label="核验下一车" onPress={() => setCompletedAction(null)} />
            <Button label="返回工作台" variant="secondary" onPress={() => router.back()} />
          </View>
        </View>
      </ScreenScaffold>
    );
  }

  return (
    <ScreenScaffold
      scroll
      maxWidth="form"
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="出厂核验"
        subtitle="门卫岗放行依据核对（点击下方标签切换现场常见情况）"
        onBack={() => router.back()}
      />

      <View className="mb-5 flex-row rounded-xl border border-border bg-surface-secondary p-1">
        {(
          [
            { key: 'pass', label: '可放行' },
            { key: 'hold', label: '暂缓放行' },
            { key: 'reject', label: '拒收退厂' },
          ] as const
        ).map((item) => {
          const selected = scenario === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => handleSelectScenario(item.key)}
              accessibilityRole="button"
              className={cn(
                'min-h-[40px] flex-1 items-center justify-center rounded-lg px-2 py-1.5',
                selected ? 'border border-border bg-surface' : 'bg-transparent',
              )}
            >
              <Text
                variant="body-sm"
                tone={selected ? 'brand' : 'secondary'}
                className={selected ? 'font-semibold' : 'font-normal'}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {scenario === 'pass' ? (
        <View className="gap-5">
          <View className="items-center rounded-xl border border-success-border bg-success-subtle px-5 py-6">
            <CheckCircle2 size={36} color={colors.successForeground} />
            <Text variant="title-sm" tone="success" className="mt-3">
              依据齐全，允许放行
            </Text>
            <Text variant="body-sm" tone="secondary" className="mt-1 text-center">
              云端已确认有效正式磅单与库管审批出门证
            </Text>
          </View>

          <View className="rounded-xl border border-border bg-surface p-4">
            <View className="flex-row items-center justify-between">
              <Text variant="title-sm" tabular>
                晋J·62819
              </Text>
              <StatusBadge label="出门证有效" tone="success" />
            </View>
            <Separator className="my-3.5" />
            <View className="gap-2.5">
              <View className="flex-row justify-between">
                <Text variant="body-sm" tone="secondary">
                  送货物料
                </Text>
                <Text variant="body-sm" className="font-medium">
                  红高粱（晋中丰源粮行）
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text variant="body-sm" tone="secondary">
                  关联磅单净重
                </Text>
                <Text variant="body-sm" tabular className="font-semibold">
                  31.45 吨（WB202612050018）
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text variant="body-sm" tone="secondary">
                  开证审批人
                </Text>
                <Text variant="body-sm">库管 张海涛 · 14:38</Text>
              </View>
            </View>
          </View>

          <Button
            label="登记确认出厂"
            size="lg"
            onPress={() => setConfirmOpen(true)}
          />
        </View>
      ) : null}

      {scenario === 'hold' ? (
        <View className="gap-5">
          <View className="items-center rounded-xl border border-warning-border bg-warning-subtle px-5 py-6">
            <Clock size={36} color={colors.warningForeground} />
            <Text variant="title-sm" tone="warning" className="mt-3">
              暂缓放行 · 等待磅单同步
            </Text>
            <Text variant="body-sm" tone="secondary" className="mt-1.5 text-center">
              一厂磅房刚作了磅单重开，云端还在等待新磅单回传。请先不要抬杆，联系磅房确认后再点下方刷新。
            </Text>
          </View>

          <View className="rounded-xl border border-border bg-surface p-4">
            <View className="flex-row items-center justify-between">
              <Text variant="title-sm" tabular>
                晋K·51208
              </Text>
              <StatusBadge label="磅单重开同步中" tone="warning" />
            </View>
            <Separator className="my-3.5" />
            <Text variant="body-sm" tone="secondary">
              原磅单 WB202612050012 已作废，等待一厂地磅上传重开后的有效磅单。
            </Text>
          </View>

          <Button
            label="重新核验状态"
            variant="secondary"
            size="lg"
            onPress={() => setScenario('pass')}
          />
        </View>
      ) : null}

      {scenario === 'reject' ? (
        <View className="gap-5">
          <View className="items-center rounded-xl border border-danger-border bg-danger-subtle px-5 py-6">
            <AlertTriangle size={36} color={colors.dangerForeground} />
            <Text variant="title-sm" tone="danger" className="mt-3">
              化验拒收 · 原车退厂
            </Text>
            <Text variant="body-sm" tone="secondary" className="mt-1.5 text-center">
              本车因水分超标拒收，未卸粮也无出门证，请核对车牌与拒收化验单后放行离场。
            </Text>
          </View>

          <View className="rounded-xl border border-border bg-surface p-4">
            <View className="flex-row items-center justify-between">
              <Text variant="title-sm" tabular>
                晋K·40912
              </Text>
              <StatusBadge label="有效拒收单" tone="danger" />
            </View>
            <Separator className="my-3.5" />
            <View className="gap-2.5">
              <View className="flex-row justify-between">
                <Text variant="body-sm" tone="secondary">
                  拒收原因
                </Text>
                <Text variant="body-sm" tone="danger" tabular className="font-medium">
                  小麦水分 17.6%（超标）
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text variant="body-sm" tone="secondary">
                  化验员
                </Text>
                <Text variant="body-sm">王敏 · 09:38</Text>
              </View>
            </View>
          </View>

          <Button
            label="登记拒收退厂"
            variant="destructive"
            size="lg"
            onPress={() => setConfirmOpen(true)}
          />
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirmOpen}
        title={scenario === 'reject' ? '确认登记拒收退厂？' : '确认车辆已出厂？'}
        description={
          scenario === 'reject'
            ? '确认后将登记晋K·40912 拒收退厂时间与门卫信息，操作不可撤销。'
            : '确认后将登记晋J·62819 实际出厂时间，每趟流转单只能确认一次。'
        }
        confirmLabel={scenario === 'reject' ? '确认退厂' : '确认出厂'}
        destructive={scenario === 'reject'}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          setCompletedAction(scenario === 'reject' ? 'reject' : 'pass');
        }}
      />
    </ScreenScaffold>
  );
}
