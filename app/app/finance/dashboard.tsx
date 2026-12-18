import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import {
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
  SectionHeader,
  type SelectOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fetchCompanies, fetchFinanceDashboard } from '@/features/finance/api';
import { ACCOUNT_TYPE_LABELS, fmtMoney } from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export default function FinanceDashboardScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const [companyId, setCompanyId] = useState<number | undefined>(undefined);

  const companiesQuery = useQuery({
    queryKey: ['app-fin-companies'],
    queryFn: fetchCompanies,
  });

  const query = useQuery({
    queryKey: ['app-finance-dashboard', companyId ?? 0],
    queryFn: () => fetchFinanceDashboard(companyId),
  });

  const companyOptions = useMemo<SelectOption<number>[]>(
    () =>
      (companiesQuery.data ?? []).map((c) => ({
        value: c.id,
        label: c.name,
        subtitle: c.code,
        badge: c.isDefault ? '默认' : undefined,
        badgeTone: 'info',
        keywords: [c.code, c.name],
      })),
    [companiesQuery.data],
  );

  const data = query.data;
  const companyParam = companyId ? `&companyId=${companyId}` : '';

  return (
    <ScreenScaffold
      scroll
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="资金与欠票概览"

        onBack={() => safeBack(router)}
      />

      {(companiesQuery.data ?? []).length > 1 ? (
        <View className="mb-4">
          <SearchableSelect
            title="筛选公司主体"
            placeholder="全部公司主体"
            options={companyOptions}
            value={companyId}
            clearable
            onChange={(val) => setCompanyId(val)}
          />
        </View>
      ) : null}

      {query.isLoading ? (
        <LoadingState message="正在汇总资金数据..." />
      ) : query.isError ? (
        <ErrorState
          title="加载失败"
          message={query.error instanceof Error ? query.error.message : '请稍后重试'}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <View className="gap-5 pb-6">
          <View className="overflow-hidden rounded-2xl border border-border bg-surface">
            <Pressable
              onPress={() => router.push(('/finance/cashier?tab=records&currentMonth=1'+companyParam) as Href)}
              accessibilityRole="button"
              className="flex-row items-center justify-between px-4 py-3.5 active:bg-surface-secondary"
            >
              <Text variant="body-sm" tone="secondary">本月实付净额</Text>
              <View className="flex-row items-center gap-1.5">
                <Text variant="title-sm" tabular>¥ {fmtMoney(data?.monthPaidAmount)}</Text>
                <ChevronRight size={16} color={colors.foregroundTertiary} />
              </View>
            </Pressable>
            <Separator />
            <Pressable
              onPress={() =>
                router.push(
                  (companyId ? `/finance/unbilled?companyId=${companyId}` : '/finance/unbilled') as Href,
                )
              }
              accessibilityRole="button"
              className="flex-row items-center justify-between px-4 py-3.5 active:bg-surface-secondary"
            >
              <Text variant="body-sm" tone="secondary">累计欠票总额</Text>
              <View className="flex-row items-center gap-1.5">
                <Text
                  variant="title-sm"
                  tabular
                  tone={Number(data?.totalUnbilled ?? 0) > 0 ? 'danger' : 'default'}
                >
                  ¥ {fmtMoney(data?.totalUnbilled)}
                </Text>
                <ChevronRight size={16} color={colors.foregroundTertiary} />
              </View>
            </Pressable>
            <Separator />
            <Pressable
              onPress={() => router.push(('/finance/cashier?tab=queue'+companyParam) as Href)}
              accessibilityRole="button"
              className="flex-row items-center justify-between px-4 py-3.5 active:bg-surface-secondary"
            >
              <Text variant="body-sm" tone="secondary">待出纳付款单</Text>
              <View className="flex-row items-center gap-1.5">
                <Text variant="body-strong" tabular>{data?.pendingCashierCount ?? 0} 笔</Text>
                <ChevronRight size={16} color={colors.foregroundTertiary} />
              </View>
            </Pressable>
            <Separator />
            <View className="flex-row items-center justify-between px-4 py-3.5">
              <Text variant="body-sm" tone="secondary">7日内到期计划</Text>
              <Text variant="body-strong" tabular>{data?.duePlanCount ?? 0} 期</Text>
            </View>
          </View>

          <View>
            <SectionHeader
              title="分类账户余额"

              action={
                <Pressable
                  onPress={() =>
                    router.push(
                      (companyId ? `/finance/accounts?companyId=${companyId}` : '/finance/accounts') as Href,
                    )
                  }
                >
                  <Text variant="caption" tone="brand" className="font-medium">
                    全部账户
                  </Text>
                </Pressable>
              }
            />
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {(data?.balances ?? []).length === 0 ? (
                <View className="p-4">
                  <Text variant="body-sm" tone="secondary">暂无启用资金账户</Text>
                </View>
              ) : (
                (data?.balances ?? []).map((b, idx) => (
                  <React.Fragment key={b.accountType}>
                    {idx > 0 ? <Separator /> : null}
                    <Pressable
                      onPress={() =>
                        router.push(
                          `/finance/accounts?accountType=${b.accountType}${companyParam}` as Href,
                        )
                      }
                      accessibilityRole="button"
                      className="flex-row items-center justify-between px-4 py-3.5 active:bg-surface-secondary"
                    >
                      <View>
                        <Text variant="body-strong">
                          {ACCOUNT_TYPE_LABELS[b.accountType] ?? b.accountType}
                        </Text>
                        <Text variant="caption" tone="secondary">
                          {b.count} 个账户
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-1.5">
                        <Text variant="title-sm" tabular>¥ {fmtMoney(b.total)}</Text>
                        <ChevronRight size={16} color={colors.foregroundTertiary} />
                      </View>
                    </Pressable>
                  </React.Fragment>
                ))
              )}
            </View>
          </View>
        </View>
      )}
    </ScreenScaffold>
  );
}
