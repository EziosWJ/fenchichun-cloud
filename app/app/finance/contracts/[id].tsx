import React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, SectionHeader, StatusBadge } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fetchContractDetail } from '@/features/finance/api';
import { CONTRACT_STATUS_META, fmtMoney } from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export default function ContractDetailScreen() {
  const router = useRouter();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{ id?: string }>();
  const contractId = Number(params.id ?? 0);

  const query = useQuery({
    queryKey: ['app-fin-contract-detail', contractId],
    queryFn: () => fetchContractDetail(contractId),
    enabled: Number.isFinite(contractId) && contractId > 0,
  });

  const c = query.data;
  const total = Number(c?.totalAmount ?? 0);
  const paid = Number(c?.paidAmount ?? 0);
  const progressPct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  const statusMeta = CONTRACT_STATUS_META[c?.status ?? 'ACTIVE'] ?? {
    label: c?.status ?? '-',
    tone: 'neutral' as const,
  };

  return (
    <ScreenScaffold
      scroll
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="合同详情"
        subtitle={c ? c.contractNo : '合同执行进度与分期付款计划'}
        onBack={() => safeBack(router, '/finance/requests')}
      />

      {query.isLoading ? (
        <LoadingState message="正在加载合同详情..." />
      ) : query.isError || !c ? (
        <ErrorState
          title="加载失败"
          message={query.error instanceof Error ? query.error.message : '合同不存在或无权查看'}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <View className="gap-5 pb-6">
          <View className="rounded-2xl border border-border bg-surface p-4 gap-3">
            <View className="flex-row items-start justify-between gap-2">
              <View className="flex-1">
                <Text variant="caption" tone="secondary">
                  {c.contractNo}
                </Text>
                <Text variant="title-sm" className="mt-0.5">
                  {c.title}
                </Text>
              </View>
              <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
            </View>

            <View className="gap-1.5">
              <View className="flex-row justify-between">
                <Text variant="caption" tone="secondary">付款进度</Text>
                <Text variant="caption" tabular className="font-semibold">{progressPct}%</Text>
              </View>
              <View className="h-2 w-full overflow-hidden rounded-full bg-surface-secondary">
                <View className="h-full rounded-full bg-brand" style={{ width: `${progressPct}%` }} />
              </View>
            </View>

            <Separator />

            <View className="flex-row flex-wrap gap-y-3">
              <View className="w-1/2">
                <Text variant="caption" tone="secondary">合同总额</Text>
                <Text variant="body-strong" tabular className="mt-0.5">¥ {fmtMoney(c.totalAmount)}</Text>
              </View>
              <View className="w-1/2">
                <Text variant="caption" tone="secondary">已申请金额</Text>
                <Text variant="body-strong" tabular className="mt-0.5">¥ {fmtMoney(c.requestedAmount)}</Text>
              </View>
              <View className="w-1/2">
                <Text variant="caption" tone="secondary">累计实付</Text>
                <Text variant="body-strong" tabular className="mt-0.5">¥ {fmtMoney(c.paidAmount)}</Text>
              </View>
              <View className="w-1/2">
                <Text variant="caption" tone="secondary">合同欠票</Text>
                <Text
                  variant="body-strong"
                  tabular
                  tone={Number(c.unbilledAmount) > 0 ? 'danger' : 'default'}
                  className="mt-0.5"
                >
                  ¥ {fmtMoney(c.unbilledAmount)}
                </Text>
              </View>
            </View>
          </View>

          <View>
            <SectionHeader title="基本信息" />
            <View className="rounded-2xl border border-border bg-surface p-4 gap-2.5">
              <Row label="往来主体" value={c.partyName || `往来方 #${c.partyId}`} />
              <Row
                label="责任部门 / 人"
                value={`${c.deptName || '未分配'}${c.ownerName ? ` · ${c.ownerName}` : ''}`}
              />
              <Row label="签订日期" value={c.signedDate || '-'} tabular />
              <Row label="合同周期" value={`${c.startDate || '-'} 至 ${c.endDate || '-'}`} tabular />
              {c.remark ? <Row label="备注" value={c.remark} /> : null}
            </View>
          </View>

          <View>
            <SectionHeader title="分期付款计划" />
            {(c.plans ?? []).length === 0 ? (
              <EmptyState title="暂无分期计划" description="该合同未设置分期付款节点。" />
            ) : (
              <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                {(c.plans ?? []).map((plan, idx) => (
                  <React.Fragment key={plan.id}>
                    {idx > 0 ? <Separator /> : null}
                    <View className="p-4 gap-1">
                      <View className="flex-row items-center justify-between">
                        <Text variant="body-strong">{plan.stageName}</Text>
                        <Text variant="title-sm" tabular>¥ {fmtMoney(plan.planAmount)}</Text>
                      </View>
                      <Text variant="caption" tone="secondary" tabular>
                        计划付款日：{plan.dueDate}
                        {plan.remark ? ` · ${plan.remark}` : ''}
                      </Text>
                    </View>
                  </React.Fragment>
                ))}
              </View>
            )}
          </View>
        </View>
      )}
    </ScreenScaffold>
  );
}

function Row({ label, value, tabular = false }: { label: string; value: string; tabular?: boolean }) {
  return (
    <View className="flex-row items-start justify-between gap-4">
      <Text variant="body-sm" tone="secondary">{label}</Text>
      <Text variant="body-sm" tabular={tabular} className="flex-1 text-right font-medium">{value}</Text>
    </View>
  );
}
