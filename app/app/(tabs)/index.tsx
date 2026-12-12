import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useBreakpoint, useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import {
  ScreenScaffold,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { EmptyState, OfflineBanner } from '@/components/feedback';
import { fetchCashierQueue, fetchPendingApprovals } from '@/features/finance/api';
import { fmtMoney } from '@/features/finance/format';
import { fetchGrainTrips, formatGrainStageLabel } from '@/features/grain-intake/api';
import { fetchWeighbridgeTickets } from '@/features/weighbridge/api';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { ModuleIcon } from '@/features/workspace/ModuleIcon';
import {
  getFeaturedWorkspaceModules,
  getModuleDomainVisual,
  type AppModuleDefinition,
} from '@/features/workspace/modules';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { hasPermission, hasRole } from '@/services/permissions';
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

  const canApprove =
    hasRole(user, ['BOSS', 'ADMIN']) || hasPermission(permissions, ['finance:approvals']);
  const canCashier =
    hasRole(user, ['CASHIER', 'ADMIN']) || hasPermission(permissions, ['finance:cashier']);
  const canGrain =
    hasRole(user, ['STORE', 'GUARD', 'ADMIN']) || hasPermission(permissions, ['grain-intake:trips']);

  const { calendarToday: todayDate } = useBeijingDayKey();

  const wbTodayQuery = useQuery({
    queryKey: ['app-home-wb-today', todayDate],
    queryFn: () =>
      fetchWeighbridgeTickets({
        page: 1,
        pageSize: 1,
        status: 'valid',
        from: todayDate,
        to: todayDate,
      }),
    enabled: Boolean(user),
    retry: false,
  });

  const approvalsQuery = useQuery({
    queryKey: ['app-home-approvals'],
    queryFn: () => fetchPendingApprovals(1),
    enabled: Boolean(user) && canApprove,
    retry: false,
  });

  const cashierQuery = useQuery({
    queryKey: ['app-home-cashier'],
    queryFn: () => fetchCashierQueue(1),
    enabled: Boolean(user) && canCashier,
    retry: false,
  });

  const grainQuery = useQuery({
    queryKey: ['app-home-grain'],
    queryFn: () => fetchGrainTrips({ page: 1, pageSize: 5 }),
    enabled: Boolean(user) && canGrain,
    retry: false,
  });

  const featuredModules = useMemo(
    () => getFeaturedWorkspaceModules(user, permissions),
    [user, permissions],
  );

  const activeGrainTrips = useMemo(
    () => (grainQuery.data?.items ?? []).filter((t) => !t.exitedAt),
    [grainQuery.data?.items],
  );

  const summaryStats = useMemo(() => {
    const list: { key: string; label: string; value: number | string; route: Href }[] = [];
    if (canApprove) {
      list.push({
        key: 'approvals',
        label: '待我审批',
        value: approvalsQuery.data?.total ?? 0,
        route: '/finance/approvals' as Href,
      });
    }
    if (canCashier) {
      list.push({
        key: 'cashier',
        label: '待付队列',
        value: cashierQuery.data?.total ?? 0,
        route: '/finance/cashier' as Href,
      });
    }
    if (canGrain) {
      list.push({
        key: 'grain',
        label: '在场原粮',
        value: activeGrainTrips.length,
        route: '/grain-intake/flow' as Href,
      });
    }
    const wbTodayValue: number | string = wbTodayQuery.isPending
      ? '…'
      : wbTodayQuery.isError
        ? '-'
        : (wbTodayQuery.data?.total ?? 0);
    list.push({
      key: 'weighbridge',
      label: '今日过磅',
      value: wbTodayValue,
      route: '/weighbridge/records' as Href,
    });
    if (list.length < 3 && !canApprove) {
      list.unshift({
        key: 'requests',
        label: '付款申请',
        value: 0,
        route: '/finance/requests' as Href,
      });
    }
    return list.slice(0, 3);
  }, [
    canApprove,
    canCashier,
    canGrain,
    approvalsQuery.data?.total,
    cashierQuery.data?.total,
    activeGrainTrips.length,
    wbTodayQuery.isPending,
    wbTodayQuery.isError,
    wbTodayQuery.data?.total,
  ]);

  const pendingTasks = useMemo<PendingTask[]>(() => {
    const tasks: PendingTask[] = [];
    for (const item of (approvalsQuery.data?.items ?? []).slice(0, 3)) {
      const rc = item.riskContext;
      tasks.push({
        id: `wf-${item.taskId}`,
        title: rc ? `${rc.partyName} · ¥${fmtMoney(rc.requestAmount)}` : `${item.nodeName} · 单据 #${item.bizId}`,
        meta: rc ? `${rc.requestNo} · ${rc.applicantName} · ${rc.purpose}` : item.nodeName,
        badge: '待审批',
        tone: 'brand',
        route: `/finance/requests/${item.bizId}?taskId=${item.taskId}` as Href,
      });
    }
    for (const req of (cashierQuery.data?.items ?? []).slice(0, 2)) {
      tasks.push({
        id: `cashier-${req.id}`,
        title: `${req.payeeNameSnapshot} · 待付 ¥${fmtMoney(Number(req.amount) - Number(req.paidAmount))}`,
        meta: `${req.requestNo} · ${req.purpose}`,
        badge: '待付款',
        tone: 'info',
        route: `/finance/requests/${req.id}` as Href,
      });
    }
    for (const trip of activeGrainTrips.slice(0, 2)) {
      tasks.push({
        id: `grain-${trip.id}`,
        title: `${trip.plate} · ${trip.materialName || trip.materialCode}`,
        meta: `${trip.number} · ${trip.partyName || '未核实供应商'} · ${trip.siteCode}`,
        badge: formatGrainStageLabel(trip.stage, trip.inspectionMethod),
        tone: 'warning',
        route: `/grain-intake/trips/${trip.id}` as Href,
      });
    }
    return tasks;
  }, [approvalsQuery.data?.items, cashierQuery.data?.items, activeGrainTrips]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refreshContext(),
        canApprove ? approvalsQuery.refetch() : Promise.resolve(),
        canCashier ? cashierQuery.refetch() : Promise.resolve(),
        canGrain ? grainQuery.refetch() : Promise.resolve(),
        wbTodayQuery.refetch(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleModulePress = (mod: AppModuleDefinition) => {
    if (mod.route) {
      router.push(mod.route);
    }
  };

  const roleLabels = user?.roles.map((r) => r.roleName).join(' / ') || '员工';
  const subtitle = `${user?.dept?.deptName ? `${user.dept.deptName} · ` : ''}${roleLabels}`;

  return (
    <ScreenScaffold
      scroll
      refreshing={refreshing}
      onRefresh={() => void handleRefresh()}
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
          {summaryStats.map((stat, idx) => (
            <Pressable
              key={stat.key}
              onPress={() => router.push(stat.route)}
              accessibilityRole="button"
              className={`flex-1 items-center rounded-xl py-1 active:bg-brand-foreground/10 ${
                idx === 1 && summaryStats.length === 3 ? 'border-x border-brand-foreground/15' : ''
              }`}
            >
              <Text variant="title" tone="brand-foreground" tabular className="font-bold">
                {stat.value}
              </Text>
              <Text variant="caption" className="mt-0.5 text-brand-foreground/80">
                {stat.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <SectionHeader
        title="马上要办"
        action={
          <Text variant="caption" tone="secondary" tabular>
            共 {pendingTasks.length} 项
          </Text>
        }
      />
      {pendingTasks.length === 0 ? (
        <View className="mb-6">
          <EmptyState
            title="当前暂无待办事项"
            description="待审批、待付款或现场流转待办将自动汇总在此处。"
          />
        </View>
      ) : (
        <View className="mb-6 overflow-hidden rounded-2xl border border-border bg-surface">
          {pendingTasks.map((task, index) => (
            <React.Fragment key={task.id}>
              {index > 0 ? <Separator /> : null}
              <Pressable
                onPress={() => router.push(task.route)}
                accessibilityRole="button"
                className="min-h-[64px] flex-row items-center justify-between gap-3 px-4 py-3 active:bg-surface-secondary"
              >
                <View className={`h-2 w-2 rounded-full ${TASK_DOT_CLASS[task.tone]}`} />
                <View className="flex-1">
                  <Text variant="body-sm" className="font-medium" numberOfLines={1}>
                    {task.title}
                  </Text>
                  <Text variant="caption" tone="secondary" className="mt-1" numberOfLines={1}>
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
      )}

      <SectionHeader title="常用功能" />

      {featuredModules.length === 0 ? (
        <EmptyState
          title="暂无可访问的功能"
          description="当前账号尚未分配对应岗位权限，请联系管理员配置后下拉刷新。"
          actionLabel="刷新权限"
          onAction={() => void handleRefresh()}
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
