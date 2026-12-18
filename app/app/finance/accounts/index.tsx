import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { SegmentedControl, type SegmentedOption, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, StatusBadge } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fetchBankAccounts } from '@/features/finance/api';
import { ACCOUNT_TYPE_LABELS, fmtMoney } from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

const TYPE_OPTIONS: SegmentedOption<string>[] = [
  { value: 'ALL', label: '全部' },
  { value: 'BANK_CURRENT', label: '银行活期' },
  { value: 'CASH', label: '现金户' },
  { value: 'ACCEPTANCE_BILL', label: '承兑票据' },
];

export default function FinanceAccountsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{ accountType?: string; companyId?: string }>();
  const companyId = params.companyId ? Number(params.companyId) : undefined;
  const [accountType, setAccountType] = useState<string>(params.accountType || 'ALL');

  const query = useQuery({
    queryKey: ['app-fin-accounts', companyId ?? 0, accountType],
    queryFn: () => fetchBankAccounts(companyId, accountType === 'ALL' ? undefined : accountType),
  });

  const items = useMemo(() => query.data ?? [], [query.data]);

  return (
    <ScreenScaffold
      scroll
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="资金账户"
        subtitle="点击任意账户查看收支明细流水"
        onBack={() => safeBack(router, '/finance/dashboard')}
      />

      <SegmentedControl
        variant="brand"
        options={TYPE_OPTIONS}
        value={accountType}
        onChange={setAccountType}
        className="mb-4"
      />

      {query.isLoading ? (
        <LoadingState message="正在加载资金账户..." />
      ) : query.isError ? (
        <ErrorState
          title="加载失败"
          message={query.error instanceof Error ? query.error.message : '请稍后重试'}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState title="暂无资金账户" description="当前筛选条件下没有启用的资金账户。" />
      ) : (
        <View className="overflow-hidden rounded-2xl border border-border bg-surface">
          {items.map((acc, idx) => (
            <React.Fragment key={acc.id}>
              {idx > 0 ? <Separator /> : null}
              <Pressable
                onPress={() =>
                  router.push(
                    `/finance/accounts/${acc.id}?name=${encodeURIComponent(acc.accountName)}&balance=${encodeURIComponent(acc.currentBalance)}&type=${encodeURIComponent(acc.accountType)}` as Href,
                  )
                }
                accessibilityRole="button"
                className="flex-row items-center justify-between gap-3 p-4 active:bg-surface-secondary"
              >
                <View className="flex-1 gap-1">
                  <View className="flex-row items-center gap-2">
                    <Text variant="body-strong">{acc.accountName}</Text>
                    <StatusBadge
                      label={ACCOUNT_TYPE_LABELS[acc.accountType] ?? acc.accountType}
                      tone="neutral"
                    />
                  </View>
                  <Text variant="caption" tone="secondary" tabular>
                    {acc.companyName ? `${acc.companyName} · ` : ''}
                    {acc.bankName || '未填开户行'}
                    {acc.accountNo ? ` · ${acc.accountNo}` : ''}
                  </Text>
                </View>
                <View className="flex-row items-center gap-2">
                  <Text variant="title-sm" tabular>
                    ¥ {fmtMoney(acc.currentBalance)}
                  </Text>
                  <ChevronRight size={16} color={colors.foregroundTertiary} />
                </View>
              </Pressable>
            </React.Fragment>
          ))}
        </View>
      )}
    </ScreenScaffold>
  );
}
