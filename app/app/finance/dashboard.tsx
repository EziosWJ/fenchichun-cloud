import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  Banknote,
  BarChart3,
  Building2,
  ChevronDown,
  FileSpreadsheet,
  Landmark,
  type LucideIcon,
} from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import {
  DetailHero,
  KeyValueGroup,
  MetricSummaryStrip,
  PageHeader,
  ProgressBar,
  RecordRow,
  ScreenScaffold,
  SearchableSelect,
  SectionCard,
  type SelectOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fetchCompanies, fetchFinanceDashboard } from '@/features/finance/api';
import { ACCOUNT_TYPE_LABELS, fmtMoney } from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

const ACCOUNT_TYPE_ICONS: Record<string, LucideIcon> = {
  BANK_CURRENT: Landmark,
  CASH: Banknote,
  ACCEPTANCE_BILL: FileSpreadsheet,
};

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

  const selectedCompany = (companiesQuery.data ?? []).find((c) => c.id === companyId);
  const hasMultipleCompanies = (companiesQuery.data ?? []).length > 1;
  const data = query.data;
  const companyParam = companyId ? `&companyId=${companyId}` : '';

  const totalBalance = useMemo(
    () => (data?.balances ?? []).reduce((sum, b) => sum + Number(b.total || 0), 0),
    [data?.balances],
  );

  const totalAccountsCount = useMemo(
    () => (data?.balances ?? []).reduce((sum, b) => sum + b.count, 0),
    [data?.balances],
  );

  const showHero = !query.isLoading && !query.isError;

  const goMonthPaid = () =>
    router.push(`/finance/cashier?tab=records&currentMonth=1${companyParam}` as Href);
  const goUnbilled = () =>
    router.push(
      (companyId ? `/finance/unbilled?companyId=${companyId}` : '/finance/unbilled') as Href,
    );
  const goCashierQueue = () =>
    router.push(`/finance/cashier?tab=queue${companyParam}` as Href);
  const goAccounts = (accountType?: string) =>
    router.push(
      (accountType
        ? `/finance/accounts?accountType=${accountType}${companyParam}`
        : companyId
          ? `/finance/accounts?companyId=${companyId}`
          : '/finance/accounts') as Href,
    );

  return (
    <ScreenScaffold
      branded={showHero}
      scroll
      header={
        <PageHeader
          variant="sticky"
          tone={showHero ? 'navy' : 'default'}
          bordered={showHero}
          title="资金与欠票概览"
          onBack={() => safeBack(router)}
        />
      }
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {query.isLoading ? (
        <LoadingState message="正在汇总资金数据..." />
      ) : query.isError ? (
        <ErrorState
          title="加载失败"
          message={query.error instanceof Error ? query.error.message : '请稍后重试'}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <DetailHero
            eyebrow={
              hasMultipleCompanies
                ? undefined
                : selectedCompany?.name || `共 ${totalAccountsCount} 个资金账户`
            }
            title="资金总余额"
            primaryLabel={totalAccountsCount > 0 ? `${totalAccountsCount} 个启用账户` : undefined}
            primaryValue={`¥ ${fmtMoney(totalBalance)}`}
            statusSlot={
              hasMultipleCompanies ? (
                <SearchableSelect
                  title="筛选公司主体"
                  placeholder="全部公司主体"
                  options={companyOptions}
                  value={companyId}
                  clearable
                  onChange={(val) => setCompanyId(val)}
                  renderTrigger={({ open }) => (
                    <Pressable
                      onPress={open}
                      accessibilityRole="button"
                      accessibilityLabel="筛选公司主体"
                      className="flex-row items-center gap-1.5 rounded-full border border-brand-foreground/20 bg-brand-foreground/15 px-3 py-1 active:opacity-80"
                    >
                      <Building2 size={13} color={colors.champagne} />
                      <Text
                        variant="caption"
                        numberOfLines={1}
                        className="font-medium"
                        style={{ color: colors.onNavy }}
                      >
                        {selectedCompany?.name ?? '全部公司主体'}
                      </Text>
                      <ChevronDown size={13} color={colors.onNavySecondary} />
                    </Pressable>
                  )}
                />
              ) : undefined
            }
          >
            <MetricSummaryStrip
              tone="navy"
              className="mt-1"
              items={[
                {
                  key: 'monthPaid',
                  label: '本月实付',
                  value: `¥${fmtMoney(data?.monthPaidAmount)}`,
                  onPress: goMonthPaid,
                },
                {
                  key: 'unbilled',
                  label: '累计欠票',
                  value: `¥${fmtMoney(data?.totalUnbilled)}`,
                  tone: Number(data?.totalUnbilled ?? 0) > 0 ? 'danger' : 'default',
                  onPress: goUnbilled,
                },
                {
                  key: 'queue',
                  label: '待付单',
                  value: `${data?.pendingCashierCount ?? 0} 笔`,
                  onPress: goCashierQueue,
                },
                {
                  key: 'duePlans',
                  label: '7日到期',
                  value: `${data?.duePlanCount ?? 0} 期`,
                },
              ]}
            />
          </DetailHero>

          <View className="-mt-4 gap-3">
            <SectionCard title="经营指标" icon={BarChart3}>
              <KeyValueGroup
                divided
                items={[
                  {
                    label: '本月实付净额',
                    value: `¥ ${fmtMoney(data?.monthPaidAmount)}`,
                    tabular: true,
                    onPress: goMonthPaid,
                  },
                  {
                    label: '累计欠票总额',
                    value: `¥ ${fmtMoney(data?.totalUnbilled)}`,
                    tabular: true,
                    tone: Number(data?.totalUnbilled ?? 0) > 0 ? 'danger' : 'default',
                    onPress: goUnbilled,
                  },
                  {
                    label: '待出纳付款单',
                    value: `${data?.pendingCashierCount ?? 0} 笔`,
                    tabular: true,
                    onPress: goCashierQueue,
                  },
                  {
                    label: '7日内到期计划',
                    value: `${data?.duePlanCount ?? 0} 期`,
                    tabular: true,
                  },
                ]}
              />
            </SectionCard>

            <SectionCard
              title="分类账户余额"
              icon={Landmark}
              action={
                <Pressable
                  onPress={() => goAccounts()}
                  accessibilityRole="button"
                  hitSlop={8}
                  className="active:opacity-70"
                >
                  <Text variant="caption" tone="brand" className="font-medium">
                    全部账户
                  </Text>
                </Pressable>
              }
              contentPadding={(data?.balances ?? []).length > 0 ? 'none' : 'md'}
            >
              {(data?.balances ?? []).length === 0 ? (
                <Text variant="body-sm" tone="secondary">
                  暂无启用资金账户
                </Text>
              ) : (
                (data?.balances ?? []).map((b, idx) => {
                  const ratio = totalBalance > 0 ? Math.max(0, Number(b.total) / totalBalance) : 0;
                  const TypeIcon = ACCOUNT_TYPE_ICONS[b.accountType] ?? Landmark;
                  return (
                    <React.Fragment key={b.accountType}>
                      {idx > 0 ? <Separator /> : null}
                      <RecordRow
                        icon={TypeIcon}
                        iconColor={colors.moduleFinance}
                        title={ACCOUNT_TYPE_LABELS[b.accountType] ?? b.accountType}
                        primaryValue={`¥ ${fmtMoney(b.total)}`}
                        meta={`${b.count} 个账户${totalBalance > 0 ? ` · 占比 ${Math.round(ratio * 100)}%` : ''}`}
                        footer={
                          totalBalance > 0 ? (
                            <ProgressBar ratio={ratio} tone="bronze" />
                          ) : undefined
                        }
                        onPress={() => goAccounts(b.accountType)}
                      />
                    </React.Fragment>
                  );
                })
              )}
            </SectionCard>
          </View>
        </>
      )}
    </ScreenScaffold>
  );
}
