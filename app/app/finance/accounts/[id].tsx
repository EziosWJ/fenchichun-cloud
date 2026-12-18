import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, SectionHeader, StatusBadge } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fetchAccountTxns } from '@/features/finance/api';
import { ACCOUNT_TYPE_LABELS, fmtDateTime, fmtMoney, TXN_TYPE_META } from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export default function AccountTxnsScreen() {
  const router = useRouter();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{
    id?: string;
    name?: string;
    balance?: string;
    type?: string;
  }>();
  const accountId = Number(params.id ?? 0);
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['app-fin-account-txns', accountId, page],
    queryFn: () => fetchAccountTxns(accountId, page),
    enabled: Number.isFinite(accountId) && accountId > 0,
  });

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  return (
    <ScreenScaffold
      scroll
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title={params.name || `资金账户 #${accountId}`}
        subtitle={params.type ? ACCOUNT_TYPE_LABELS[params.type] ?? params.type : '账户收支流水'}
        onBack={() => safeBack(router, '/finance/accounts')}
      />

      {params.balance ? (
        <View className="mb-5 rounded-2xl border border-border bg-surface p-4 flex-row items-center justify-between">
          <Text variant="body-sm" tone="secondary">当前账户余额</Text>
          <Text variant="title" tabular>¥ {fmtMoney(params.balance)}</Text>
        </View>
      ) : null}

      <SectionHeader title="收支流水" description={`共 ${total} 笔记录`} />

      {query.isLoading ? (
        <LoadingState message="正在加载账户流水..." />
      ) : query.isError ? (
        <ErrorState
          title="加载失败"
          message={query.error instanceof Error ? query.error.message : '请稍后重试'}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState title="暂无收支流水" description="该账户暂未发生资金变动。" />
      ) : (
        <View className="gap-4 pb-6">
          <View className="overflow-hidden rounded-2xl border border-border bg-surface">
            {items.map((txn, idx) => {
              const meta = TXN_TYPE_META[txn.txnType] ?? {
                label: txn.txnType,
                tone: 'neutral' as const,
                sign: '' as const,
              };
              return (
                <React.Fragment key={txn.id}>
                  {idx > 0 ? <Separator /> : null}
                  <View className="p-4 gap-1.5">
                    <View className="flex-row items-center justify-between gap-2">
                      <StatusBadge label={meta.label} tone={meta.tone} />
                      <Text
                        variant="title-sm"
                        tabular
                        tone={meta.sign === '-' ? 'danger' : meta.sign === '+' ? 'success' : 'default'}
                      >
                        {meta.sign}¥ {fmtMoney(txn.amount)}
                      </Text>
                    </View>
                    <View className="flex-row items-center justify-between">
                      <Text variant="caption" tone="secondary" tabular>
                        业务日 {txn.bizDate} · 余额 ¥{fmtMoney(txn.balanceAfter)}
                      </Text>
                      <Text variant="caption" tone="tertiary" tabular>
                        {fmtDateTime(txn.createdAt)}
                      </Text>
                    </View>
                    {txn.operatorName || txn.remark ? (
                      <Text variant="caption" tone="secondary">
                        {txn.operatorName ? `经办：${txn.operatorName}` : ''}
                        {txn.operatorName && txn.remark ? ' · ' : ''}
                        {txn.remark || ''}
                      </Text>
                    ) : null}
                  </View>
                </React.Fragment>
              );
            })}
          </View>

          <View className="flex-row items-center justify-between">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            <Text variant="caption" tone="secondary" tabular>
              第 {page} 页 · 共 {Math.max(1, Math.ceil(total / 20))} 页
            </Text>
            <Button
              size="sm"
              variant="outline"
              disabled={page * 20 >= total}
              onPress={() => setPage((p) => p + 1)}
            >
              下一页
            </Button>
          </View>
        </View>
      )}
    </ScreenScaffold>
  );
}
