import React, { useMemo } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Separator, Text } from '@/components/ui';
import {
  DetailHero,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SectionCard,
  StatusBadge,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fetchAccountTxns } from '@/features/finance/api';
import { ACCOUNT_TYPE_LABELS, fmtDateTime, fmtMoney, TXN_TYPE_META } from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export default function AccountTxnsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{
    id?: string;
    name?: string;
    balance?: string;
    type?: string;
  }>();
  const accountId = Number(params.id ?? 0);

  const query = useInfiniteQuery({
    queryKey: ['app-fin-account-txns', accountId],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => fetchAccountTxns(accountId, pageParam),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    enabled: Number.isFinite(accountId) && accountId > 0,
  });

  const items = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );
  const total = query.data?.pages[0]?.total ?? 0;

  const displayBalance = params.balance || items[0]?.balanceAfter;
  const accountTypeLabel = params.type ? ACCOUNT_TYPE_LABELS[params.type] ?? params.type : undefined;

  return (
    <ScreenScaffold
      branded
      scroll
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          bordered
          title="账户明细"
          onBack={() => safeBack(router, '/finance/accounts')}
        />
      }
      refreshing={query.isRefetching && !query.isFetchingNextPage}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <DetailHero
        eyebrow={`账户 #${accountId}`}
        title={params.name || `资金账户 #${accountId}`}
        primaryLabel={displayBalance ? '当前余额' : undefined}
        primaryValue={displayBalance ? `¥ ${fmtMoney(displayBalance)}` : undefined}
        statusSlot={
          accountTypeLabel ? (
            <StatusBadge variant="frosted" label={accountTypeLabel} tone="info" />
          ) : undefined
        }
        metrics={[
          { label: '收支记录', value: `${total} 笔` },
          { label: '已加载', value: `${items.length} 笔` },
          { label: '最新业务日', value: items[0]?.bizDate || '—' },
        ]}
      />

      <View className="-mt-4 gap-3">
        {query.isLoading ? (
          <SectionCard>
            <LoadingState message="正在加载账户流水..." />
          </SectionCard>
        ) : query.isError ? (
          <SectionCard>
            <ErrorState
              title="加载失败"
              message={query.error instanceof Error ? query.error.message : '请稍后重试'}
              onRetry={() => void query.refetch()}
            />
          </SectionCard>
        ) : (
          <>
            <SectionCard
              title="收支流水"
              icon={ArrowLeftRight}
              meta={total > 0 ? `${total} 笔` : undefined}
              contentPadding={items.length > 0 ? 'none' : 'md'}
            >
              {items.length === 0 ? (
                <Text variant="body-sm" tone="secondary">
                  暂无收支流水
                </Text>
              ) : (
                items.map((txn, idx) => {
                  const meta = TXN_TYPE_META[txn.txnType] ?? {
                    label: txn.txnType,
                    tone: 'neutral' as const,
                    sign: '' as const,
                  };
                  const RowIcon =
                    meta.sign === '-'
                      ? ArrowUpRight
                      : meta.sign === '+'
                        ? ArrowDownLeft
                        : ArrowLeftRight;
                  const iconColor =
                    meta.sign === '-'
                      ? colors.danger
                      : meta.sign === '+'
                        ? colors.success
                        : colors.moduleFinance;
                  const metaParts = [
                    `业务日 ${txn.bizDate}`,
                    `余额 ¥${fmtMoney(txn.balanceAfter)}`,
                    txn.operatorName ? `经办 ${txn.operatorName}` : undefined,
                  ].filter(Boolean);

                  return (
                    <React.Fragment key={txn.id}>
                      {idx > 0 ? <Separator /> : null}
                      <RecordRow
                        icon={RowIcon}
                        iconColor={iconColor}
                        title={txn.remark || meta.label}
                        badge={txn.remark ? { label: meta.label, tone: meta.tone } : undefined}
                        primaryValue={`${meta.sign}¥ ${fmtMoney(txn.amount)}`}
                        primaryValueTone={
                          meta.sign === '-' ? 'danger' : meta.sign === '+' ? 'success' : 'default'
                        }
                        meta={metaParts.join(' · ')}
                        metaRight={fmtDateTime(txn.createdAt)}
                        showChevron={false}
                      />
                    </React.Fragment>
                  );
                })
              )}
            </SectionCard>

            {items.length > 0 ? (
              query.hasNextPage ? (
                <Button
                  size="sm"
                  variant="tonal"
                  className="self-center rounded-full px-6"
                  loading={query.isFetchingNextPage}
                  onPress={() => void query.fetchNextPage()}
                >
                  加载更多
                </Button>
              ) : (
                <Text variant="caption" tone="tertiary" tabular className="py-1 text-center">
                  已显示全部 {total} 笔
                </Text>
              )
            ) : null}
          </>
        )}
      </View>
    </ScreenScaffold>
  );
}
