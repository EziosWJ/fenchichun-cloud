import React, { useCallback } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, ClipboardCheck, Truck, Wallet, ReceiptText } from 'lucide-react-native';
import { ScreenScaffold } from '@/components/shared';
import { BrandHeader, LeadAction } from '@/components/shared/BrandHeader';
import { ActionRow } from '@/components/shared/ActionRow';
import { Button, Text } from '@/components/ui';
import { ErrorState, OfflineBanner } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useThemeColors } from '@/design-system';
import { useAuthStore } from '@/stores/auth';
import { MessageBell } from '@/features/messages';
import {
  fetchQueues,
  usePreferences,
  workspaceKey,
  type WorkspaceQueue,
} from '@/features/workspace/api';
import { ModuleGrid, WorkspaceGroup } from '@/features/workspace/ModuleGrid';
import { resolvePreferences, getAccessibleModules, type ModuleId } from '@/features/workspace/modules';
import {
  fetchPendingApprovals,
  fetchFinanceDashboard,
  fetchCashierQueue,
  fetchPaymentRequests,
} from '@/features/finance/api';
import { fmtMoney } from '@/features/finance/format';

const labels: Partial<Record<ModuleId, string>> = {
  'customer-settlement': '客户结算待办',
  'finance-approvals': '待我审批',
  'finance-cashier': '待付款',
  'grain-settlement-confirm': '待确认收款',
  'grain-settlement': '待确认收款',
  'finance-requests': '我的申请',
  'grain-intake-store': '待卸粮确认',
  'grain-intake-guard': '待出厂核验',
  'grain-intake-lab': '待化验',
};
const actions: Partial<Record<ModuleId, string>> = {
  'customer-settlement': '去处理',
  'finance-approvals': '去审批',
  'finance-cashier': '去付款',
  'grain-settlement-confirm': '去确认',
  'grain-settlement': '去确认',
  'finance-requests': '查看申请',
  'grain-intake-store': '原粮入厂',
  'grain-intake-guard': '出厂核验',
  'grain-intake-lab': '原粮化验',
};
function target(id: ModuleId, canConfirm: boolean, item?: WorkspaceQueue['items'][number]) {
  if (id === 'customer-settlement') {
    return item ? '/customer-settlement?requestId=' + item.id : '/customer-settlement';
  }
  if (id.startsWith('grain-intake-')) {
    const queue = id.slice('grain-intake-'.length);
    if (!item) return '/queue?queue=' + queue;
    if (queue === 'guard')
      return (
        '/grain-intake/exit-check?trip=' +
        item.id +
        (item.subtitle.includes('拒收退厂') ? '&rejected=1' : '')
      );
    return '/grain-intake/trips/' + item.id;
  }
  if (id === 'grain-settlement-confirm' || (id === 'grain-settlement' && canConfirm)) {
    return item ? `/finance/grain-settlement-confirm/${item.id}` : '/finance/grain-settlement-confirm';
  }
  if (id === 'grain-settlement')
    return '/finance/grain-settlement-records?pending=1' + (item ? '&payment=' + item.id : '');
  if (item) return '/finance/requests/' + item.id;
  return id === 'finance-approvals'
    ? '/finance/approvals'
    : id === 'finance-cashier'
      ? '/finance/cashier'
      : '/finance/requests?mine=1';
}

export default function WorkspaceScreen() {
  const router = useRouter();
  const c = useThemeColors();
  const { user, sessionVersion, permissions } = useAuthStore();
  const ids = user?.moduleIds ?? [];
  const canConfirmSettlement = ids.includes('grain-settlement-confirm');
  const { isOffline } = useNetworkStatus();
  const prefs = usePreferences();
  const key = workspaceKey(sessionVersion);
  const client = useQueryClient();
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: workspaceKey(sessionVersion) });
    void client.invalidateQueries({ queryKey: ['messages'] });
  }, [client, sessionVersion]);
  useFocusEffect(refresh);
  const field = useQuery({
    queryKey: [...key, 'field'],
    queryFn: ({ signal }) => fetchQueues(signal),
    enabled:
      ids.some((id) => id.startsWith('grain-intake-')) ||
      ids.includes('grain-settlement-confirm') ||
      ids.includes('grain-settlement') ||
      ids.includes('grain-settlement-records') ||
      ids.includes('customer-settlement'),
    retry: false,
  });
  const approval = useQuery({
    queryKey: [...key, 'approve'],
    queryFn: () => fetchPendingApprovals(),
    enabled: ids.includes('finance-approvals'),
    retry: false,
  });
  const cash = useQuery({
    queryKey: [...key, 'cashier'],
    queryFn: () => fetchCashierQueue(),
    enabled:
      ids.includes('finance-cashier') &&
      (permissions.includes('finance:cashier') || prefs.data?.primaryAction === 'finance-cashier'),
    retry: false,
  });
  const mine = useQuery({
    queryKey: [...key, 'mine'],
    queryFn: () => fetchPaymentRequests({ mine: true, pageSize: 2 }),
    enabled: ids.includes('finance-requests'),
    retry: false,
  });
  const funds = useQuery({
    queryKey: [...key, 'funds'],
    queryFn: () => fetchFinanceDashboard(),
    enabled: ids.includes('finance-dashboard'),
    retry: false,
  });
  if (!user) return null;
  const { favorites, primary } = resolvePreferences(
    user,
    prefs.data ?? { moduleIds: null, primaryAction: null },
  );
  const progress: Record<string, string> = {
    DRAFT: '草稿',
    PENDING: '审批中',
    REJECTED: '已驳回',
    WITHDRAWN: '已撤回',
    UNPAID: '待付款',
    PAID: '已付清',
    PARTIAL_PAID: '部分付款',
  };
  const queues: WorkspaceQueue[] = [];
  if (approval.data && !approval.error)
    queues.push({
      moduleId: 'finance-approvals',
      available: true,
      total: approval.data.total,
      items: approval.data.items.slice(0, 2).map((t) => ({
        id: t.bizId,
        title: t.riskContext?.partyName || t.nodeName,
        subtitle: t.riskContext?.purpose || t.nodeName,
        amountFen: t.riskContext ? Math.round(Number(t.riskContext.requestAmount) * 100) : undefined,
      })),
    });
  const add = (q: typeof mine | typeof cash, moduleId: ModuleId) => {
    if (q.data && !q.error)
      queues.push({
        moduleId,
        available: true,
        total: q.data.total,
        items: q.data.items.slice(0, 2).map((r) => ({
          id: r.id,
          title: r.payeeNameSnapshot,
          subtitle:
            moduleId === 'finance-requests'
              ? [progress[r.auditStatus === 'APPROVED' ? r.payStatus : r.auditStatus], r.purpose]
                  .filter(Boolean)
                  .join(' · ')
              : r.purpose,
          amountFen:
            Math.round(Number(r.amount) * 100) -
            (moduleId === 'finance-cashier' ? Math.round(Number(r.paidAmount) * 100) : 0),
        })),
      });
  };
  const extra = field.error ? [] : (field.data?.queues ?? []);
  queues.push(
    ...extra.filter((q) => q.moduleId === 'grain-settlement-confirm' || q.moduleId === 'grain-settlement'),
  );
  if (permissions.includes('finance:cashier') || primary?.id === 'finance-cashier')
    add(cash, 'finance-cashier');
  queues.push(
    ...extra.filter((q) => q.moduleId !== 'grain-settlement-confirm' && q.moduleId !== 'grain-settlement'),
  );
  add(mine, 'finance-requests');
  const first = queues.find((q) => q.moduleId === primary?.id);
  const lead = primary
    ? first
    : (queues.find((q) => q.available && q.total > 0 && q.moduleId !== 'finance-requests') ??
      queues.find(
        (q) =>
          q.available &&
          (q.moduleId === 'grain-settlement-confirm' || q.moduleId === 'grain-settlement'),
      ) ??
      queues.find((q) => q.available));
  const mod =
    primary ??
    getAccessibleModules(user).find((m) => m.id === lead?.moduleId) ??
    getAccessibleModules(user).find((m) => m.id === 'grain-settlement');
  const go = (href: string) => router.push(href as Href);
  const queries = [approval, cash, mine, field, funds, prefs];
  const loading = queries.some((q) => q.isLoading);
  const dashboard = funds.data;
  const metricRoutes: Record<string, string> = {
    账户余额: permissions.some((p) =>
      ['finance:accounts', 'finance:cashier', 'finance:reports', 'finance:dashboard'].includes(p),
    )
      ? '/finance/accounts'
      : '/finance/dashboard',
    待收发票: permissions.some((p) => ['finance:reports', 'finance:invoices'].includes(p))
      ? '/finance/unbilled'
      : '/finance/dashboard',
    本月实付: '/finance/cashier?tab=records&currentMonth=1',
  };
  const metrics =
    dashboard && !funds.error ? (
      <WorkspaceGroup
        title="资金与欠票"
        action={<Button label="查看详情" variant="ghost" onPress={() => go('/finance/dashboard')} />}
      >
        <View className="flex-row flex-wrap pb-3 gap-y-3">
          {(
            [
              [
                '账户余额',
                (dashboard.balances ?? []).reduce((n, b) => n + Math.round(Number(b.total) * 100), 0) /
                  100,
              ],
              ['本月实付', dashboard.monthPaidAmount],
              ['待收发票', dashboard.totalUnbilled],
            ] as const
          ).map(([label, value]) => (
            <Pressable
              accessibilityRole="button"
              key={label}
              className="grow min-h-12 items-center justify-center px-1 active:opacity-70"
              style={
                label === '本月实付'
                  ? { borderColor: c.border, borderLeftWidth: 1, borderRightWidth: 1 }
                  : undefined
              }
              onPress={() => go(metricRoutes[label]!)}
            >
              <Text variant="body-strong" className="font-bold" tabular>
                ¥{fmtMoney(value)}
              </Text>
              <Text variant="caption" tone="secondary">
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </WorkspaceGroup>
    ) : null;
  const showFundsFirst = approval.data?.total === 0 && !primary && !lead?.total;
  const showPrice =
    !lead &&
    (mod?.id === 'grain-settlement' || mod?.id === 'grain-settlement-pricing') &&
    permissions.includes('grain-settlement:price');
  return (
    <ScreenScaffold
      branded
      scroll
      maxWidth="workspace"
      refreshing={queries.some((q) => q.isRefetching)}
      onRefresh={refresh}
    >
      <BrandHeader
        title={user.nickname || user.username}
        right={<MessageBell color={c.onNavy} />}
      >
        {loading ? (
          <View accessibilityLabel="正在加载" className="h-16 rounded-xl bg-brand-foreground/10 mt-4" />
        ) : mod ? (
          <LeadAction
            label={lead ? (labels[mod.id] ?? mod.title) : '快捷操作'}
            value={
              lead?.available
                ? lead.total + (mod.id.startsWith('grain-intake-') ? ' 车' : ' 笔')
                : undefined
            }
            action={lead ? (actions[mod.id] ?? mod.title) : mod.title}
            onPress={() =>
              go(
                showPrice
                  ? '/finance/grain-settlement-pricing'
                  : mod.id === 'grain-intake-store' && permissions.includes('grain-intake:trip-edit')
                    ? '/grain-intake/register'
                    : mod.id.startsWith('grain-intake-') || !lead
                      ? mod.route
                      : target(mod.id, canConfirmSettlement),
              )
            }
          />
        ) : null}
      </BrandHeader>
      <View className="-mt-3 gap-3">
        {isOffline ? <OfflineBanner /> : null}
        {queries.map((q, i) =>
          q.error ? (
            <ErrorState key={i} message={q.error.message} onRetry={() => void q.refetch()} />
          ) : null,
        )}
        {showFundsFirst ? metrics : null}
        {[...queues]
          .sort((a, b) => Number(b === lead) - Number(a === lead))
          .map((q) => {
            const id = q.moduleId;
            if (!q.available)
              return (
                <ErrorState
                  key={id}
                  message={labels[id] + '加载失败'}
                  onRetry={() => void field.refetch()}
                />
              );
            if (!q.total && (q !== lead || showFundsFirst)) return null;
            return (
              <WorkspaceGroup
                key={id}
                title={labels[id] + ' · ' + q.total}
                action={
                  <Button
                    variant="ghost"
                    label="全部"
                    onPress={() => go(target(id, canConfirmSettlement))}
                  />
                }
              >
                {q.items.map((item) => (
                  <ActionRow
                    key={item.id}
                    icon={
                      id.startsWith('grain-intake')
                        ? Truck
                        : id === 'customer-settlement'
                          ? ReceiptText
                          : id === 'grain-settlement-confirm'
                            ? BadgeCheck
                            : id === 'grain-settlement'
                              ? ReceiptText
                              : id === 'finance-approvals'
                                ? ClipboardCheck
                                : Wallet
                    }
                    color={
                      id.startsWith('grain-intake')
                        ? c.moduleSite
                        : id === 'customer-settlement' || id === 'grain-settlement-confirm' || id === 'grain-settlement'
                          ? c.moduleSettlement
                          : c.moduleFinance
                    }
                    title={item.title}
                    subtitle={item.subtitle}
                    value={item.amountFen != null ? '¥' + fmtMoney(item.amountFen / 100) : undefined}
                    onPress={() => go(target(id, canConfirmSettlement, item))}
                  />
                ))}
                {!q.total ? (
                  <Text className="py-3" tone="secondary">
                    暂无记录
                  </Text>
                ) : null}
              </WorkspaceGroup>
            );
          })}
        {!showFundsFirst ? metrics : null}
        {!loading && !queues.length && !dashboard && !queries.some((q) => q.error) ? (
          <Text tone="secondary" className="py-4">
            暂无待办
          </Text>
        ) : null}
        {prefs.data ? (
          <WorkspaceGroup
            title="常用应用"
            action={
              <Button
                variant="ghost"
                label={favorites.length ? '管理' : '添加'}
                onPress={() => go('/favorites')}
              />
            }
          >
            <ModuleGrid modules={favorites} />
          </WorkspaceGroup>
        ) : null}
      </View>
    </ScreenScaffold>
  );
}
