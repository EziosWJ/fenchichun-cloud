import React from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, SectionHeader, StatusBadge } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fetchUnbilledReport } from '@/features/finance/api';
import { fmtMoney } from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export default function FinanceUnbilledScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{ companyId?: string }>();
  const companyId = params.companyId ? Number(params.companyId) : undefined;

  const query = useQuery({
    queryKey: ['app-fin-unbilled', companyId ?? 0],
    queryFn: () => fetchUnbilledReport(companyId),
  });

  const items = query.data ?? [];
  const totalUnbilled = items.reduce((acc, it) => acc + Number(it.unbilledAmount || 0), 0);

  return (
    <ScreenScaffold
      scroll
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="往来欠票明细"
        subtitle="按往来方统计已实付但尚未回票的金额"
        onBack={() => safeBack(router, '/finance/dashboard')}
      />

      {query.isLoading ? (
        <LoadingState message="正在汇总欠票明细..." />
      ) : query.isError ? (
        <ErrorState
          title="加载失败"
          message={query.error instanceof Error ? query.error.message : '请稍后重试'}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState title="暂无欠票记录" description="当前所有已实付单据均已回齐发票或无需开票。" />
      ) : (
        <View className="gap-5 pb-6">
          <View className="rounded-2xl border border-border bg-surface p-4 flex-row items-center justify-between">
            <View>
              <Text variant="caption" tone="secondary">欠票汇总</Text>
              <Text variant="caption" tone="secondary" className="mt-0.5">
                涉及 {items.length} 家往来单位
              </Text>
            </View>
            <Text variant="title" tone={totalUnbilled > 0 ? 'danger' : 'default'} tabular>
              ¥ {fmtMoney(totalUnbilled)}
            </Text>
          </View>

          <View>
            <SectionHeader title="按往来单位明细" description="点击单位可查看对应欠票付款单" />
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {items.map((item, idx) => (
                <React.Fragment key={item.partyId}>
                  {idx > 0 ? <Separator /> : null}
                  <Pressable
                    onPress={() =>
                      router.push(
                        `/finance/requests?keyword=${encodeURIComponent(item.partyName)}` as Href,
                      )
                    }
                    accessibilityRole="button"
                    className="flex-row items-center justify-between gap-3 p-4 active:bg-surface-secondary"
                  >
                    <View className="flex-1 gap-1">
                      <View className="flex-row items-center gap-2">
                        <Text variant="body-strong" numberOfLines={1}>
                          {item.partyName}
                        </Text>
                        <StatusBadge label={`${item.requestCount} 笔`} tone="neutral" />
                      </View>
                      <Text variant="caption" tone="secondary" tabular>
                        实付 ¥{fmtMoney(item.paidAmount)} · 已回票 ¥{fmtMoney(item.invoicedAmount)}
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-2">
                      <Text
                        variant="title-sm"
                        tabular
                        tone={Number(item.unbilledAmount) > 0 ? 'danger' : 'default'}
                      >
                        ¥ {fmtMoney(item.unbilledAmount)}
                      </Text>
                      <ChevronRight size={16} color={colors.foregroundTertiary} />
                    </View>
                  </Pressable>
                </React.Fragment>
              ))}
            </View>
          </View>
        </View>
      )}
    </ScreenScaffold>
  );
}
