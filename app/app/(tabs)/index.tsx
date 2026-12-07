import React, { useMemo, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useBreakpoint, useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import {
  ScreenScaffold,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { EmptyState, OfflineBanner } from '@/components/feedback';
import { ModuleIcon } from '@/features/workspace/ModuleIcon';
import {
  getAccessibleModules,
  getModuleDomainVisual,
  type AppModuleDefinition,
} from '@/features/workspace/modules';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 9) return '早上好';
  if (hour < 12) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

interface PendingTask {
  id: string;
  title: string;
  meta: string;
  badge: string;
  tone: 'warning' | 'info' | 'brand';
  route: Href;
}

const SAMPLE_PENDING_TASKS: PendingTask[] = [
  {
    id: 'task-unload',
    title: '晋J·88321 红高粱 · 等待 3 号仓卸粮确认',
    meta: '晋中丰源粮行 · 首磅毛重 48.20 吨',
    badge: '待卸粮',
    tone: 'warning',
    route: '/grain-intake/flow' as Href,
  },
  {
    id: 'task-guard',
    title: '晋J·62819 出厂核验 · 门卫放行待确认',
    meta: '一厂磅单与出门证已关联 · 净重 31.45 吨',
    badge: '待放行',
    tone: 'info',
    route: '/grain-intake/exit-check' as Href,
  },
  {
    id: 'task-expense',
    title: '张伟 · 一厂出差过路费报销 ¥640.00',
    meta: '差旅交通 · 附电子发票 2 张',
    badge: '待填报',
    tone: 'brand',
    route: '/finance/expense-form' as Href,
  },
];

const TASK_DOT_CLASS: Record<PendingTask['tone'], string> = {
  warning: 'bg-warning',
  info: 'bg-info',
  brand: 'bg-brand',
};

export default function WorkspaceScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isCompact } = useBreakpoint();
  const user = useAuthStore((state) => state.user);
  const permissions = useAuthStore((state) => state.permissions);
  const refreshContext = useAuthStore((state) => state.refreshContext);
  const activeFactoryName = useWorkspaceStore((state) => state.activeFactoryName);
  const { isOffline } = useNetworkStatus();
  const [refreshing, setRefreshing] = useState(false);

  const featuredModules = useMemo(
    () => getAccessibleModules(user, permissions).filter((item) => item.featuredOnWorkspace),
    [user, permissions],
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshContext();
    } finally {
      setRefreshing(false);
    }
  };

  const handleModulePress = (mod: AppModuleDefinition) => {
    if (mod.route) {
      router.push(mod.route);
      return;
    }
    Alert.alert(mod.title, `${mod.subtitle}\n\n功能正在对接后台接口，敬请期待。`);
  };

  const roleLabels = user?.roles.map((r) => r.roleName).join(' / ') || '员工';
  const subtitle = `${user?.dept?.deptName ? `${user.dept.deptName} · ` : ''}${roleLabels}`;

  return (
    <ScreenScaffold
      scroll
      refreshing={refreshing}
      onRefresh={handleRefresh}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <View className="mb-6 rounded-2xl bg-brand p-5">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1">
            <Text variant="title" tone="brand-foreground" className="font-semibold">
              {`${getTimeGreeting()}，${user?.nickname || user?.username || '同事'}`}
            </Text>
            <Text variant="body-sm" className="mt-1 text-brand-foreground/80">
              {subtitle}
            </Text>
          </View>
          <View className="flex-row items-center gap-1.5">
            {isOffline ? (
              <View className="rounded-full bg-brand-foreground/15 px-2.5 py-1">
                <Text variant="caption" tone="brand-foreground" className="font-medium">
                  离线
                </Text>
              </View>
            ) : null}
            <View className="rounded-full bg-brand-foreground/15 px-3 py-1">
              <Text variant="caption" tone="brand-foreground" className="font-medium">
                {activeFactoryName ?? '全部厂区'}
              </Text>
            </View>
          </View>
        </View>

        <View className="mt-5 flex-row border-t border-brand-foreground/15 pt-4">
          <Pressable
            onPress={() => router.push('/finance/expense-form' as Href)}
            accessibilityRole="button"
            className="flex-1 items-center rounded-xl py-1 active:bg-brand-foreground/10"
          >
            <Text variant="title" tone="brand-foreground" tabular className="font-bold">
              2
            </Text>
            <Text variant="caption" className="mt-0.5 text-brand-foreground/80">
              待办报销
            </Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/grain-intake/flow' as Href)}
            accessibilityRole="button"
            className="flex-1 items-center rounded-xl border-x border-brand-foreground/15 py-1 active:bg-brand-foreground/10"
          >
            <Text variant="title" tone="brand-foreground" tabular className="font-bold">
              3
            </Text>
            <Text variant="caption" className="mt-0.5 text-brand-foreground/80">
              在场原粮
            </Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/weighbridge/records' as Href)}
            accessibilityRole="button"
            className="flex-1 items-center rounded-xl py-1 active:bg-brand-foreground/10"
          >
            <Text variant="title" tone="brand-foreground" tabular className="font-bold">
              18
            </Text>
            <Text variant="caption" className="mt-0.5 text-brand-foreground/80">
              今日过磅
            </Text>
          </Pressable>
        </View>
      </View>

      <SectionHeader
        title="马上要办"
        action={
          <Text variant="caption" tone="secondary" tabular>
            共 {SAMPLE_PENDING_TASKS.length} 项
          </Text>
        }
      />
      <View className="mb-6 overflow-hidden rounded-2xl border border-border bg-surface">
        {SAMPLE_PENDING_TASKS.map((task, index) => (
          <React.Fragment key={task.id}>
            {index > 0 ? <Separator /> : null}
            <Pressable
              onPress={() => router.push(task.route)}
              accessibilityRole="button"
              className="min-h-[64px] flex-row items-center justify-between gap-3 px-4 py-3 active:bg-surface-secondary"
            >
              <View className={`h-2 w-2 rounded-full ${TASK_DOT_CLASS[task.tone]}`} />
              <View className="flex-1">
                <Text variant="body-sm" className="font-medium">
                  {task.title}
                </Text>
                <Text variant="caption" tone="secondary" className="mt-1">
                  {task.meta}
                </Text>
              </View>
              <View className="flex-row items-center gap-2">
                <StatusBadge label={task.badge} tone={task.tone} />
                <ChevronRight size={16} color={colors.foregroundTertiary} />
              </View>
            </Pressable>
          </React.Fragment>
        ))}
      </View>

      <SectionHeader title="常用功能" />

      {featuredModules.length === 0 ? (
        <EmptyState
          title="暂无可访问的功能"
          description="当前账号尚未分配对应岗位权限，请联系管理员配置后下拉刷新。"
          actionLabel="刷新权限"
          onAction={handleRefresh}
        />
      ) : (
        <View className="-mx-1.5 flex-row flex-wrap">
          {featuredModules.map((mod) => {
            const domainVisual = getModuleDomainVisual(mod.domain);
            return (
              <View
                key={mod.id}
                className={isCompact ? 'mb-3 w-1/2 px-1.5' : 'mb-3 w-1/4 px-1.5'}
              >
                <Pressable
                  onPress={() => handleModulePress(mod)}
                  accessibilityRole="button"
                  accessibilityLabel={mod.title}
                  className="min-h-[116px] justify-between rounded-2xl border border-border bg-surface p-3.5 active:bg-surface-secondary"
                >
                  <View
                    className={`h-10 w-10 items-center justify-center rounded-xl ${domainVisual.iconBgClass}`}
                  >
                    <ModuleIcon name={mod.iconName} color={domainVisual.getIconColor(colors)} />
                  </View>
                  <View className="mt-3">
                    <Text variant="body-strong" numberOfLines={1}>
                      {mod.title}
                    </Text>
                    <Text variant="caption" tone="secondary" className="mt-0.5" numberOfLines={1}>
                      {mod.subtitle}
                    </Text>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
      )}
    </ScreenScaffold>
  );
}
