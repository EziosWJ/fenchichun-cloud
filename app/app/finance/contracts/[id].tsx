import React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, FileSignature, TrendingUp } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import {
  DetailHero,
  KeyValueGroup,
  PageHeader,
  ProgressBar,
  RecordRow,
  ScreenScaffold,
  SectionCard,
  StatusBadge,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fetchContractDetail } from '@/features/finance/api';
import { CONTRACT_STATUS_META, fmtMoney } from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export default function ContractDetailScreen() {
  const router = useRouter();
  const colors = useThemeColors();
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
  const paidRatio = total > 0 ? paid / total : 0;
  const progressPct = total > 0 ? Math.min(100, Math.round(paidRatio * 100)) : 0;
  const statusMeta = CONTRACT_STATUS_META[c?.status ?? 'ACTIVE'] ?? {
    label: c?.status ?? '-',
    tone: 'neutral' as const,
  };

  const showHero = Boolean(c && !query.isLoading && !query.isError);

  return (
    <ScreenScaffold
      branded={showHero}
      scroll
      header={
        <PageHeader
          variant="sticky"
          tone={showHero ? 'navy' : 'default'}
          bordered={showHero}
          title="合同详情"
          onBack={() => safeBack(router, '/finance/requests')}
        />
      }
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {query.isLoading ? (
        <LoadingState message="正在加载合同详情..." />
      ) : query.isError || !c ? (
        <ErrorState
          title="加载失败"
          message={query.error instanceof Error ? query.error.message : '合同不存在或无权查看'}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <DetailHero
            eyebrow={c.contractNo}
            title={c.title}
            primaryLabel="合同总额"
            primaryValue={`¥ ${fmtMoney(c.totalAmount)}`}
            statusSlot={
              <StatusBadge variant="frosted" label={statusMeta.label} tone={statusMeta.tone} />
            }
            metrics={[
              { label: '已申请', value: `¥${fmtMoney(c.requestedAmount)}` },
              { label: '累计实付', value: `¥${fmtMoney(c.paidAmount)}` },
              { label: '已回票', value: `¥${fmtMoney(c.invoicedAmount)}` },
              {
                label: '合同欠票',
                value: `¥${fmtMoney(c.unbilledAmount)}`,
                tone: Number(c.unbilledAmount) > 0 ? 'danger' : 'default',
              },
            ]}
          />

          <View className="-mt-4 gap-3">
            <SectionCard title="执行进度" icon={TrendingUp} meta={`${progressPct}%`}>
              <View className="gap-2">
                <ProgressBar ratio={paidRatio} tone="bronze" />
                <View className="flex-row items-center justify-between">
                  <Text variant="caption" tone="secondary" tabular>
                    已实付 ¥{fmtMoney(c.paidAmount)}
                  </Text>
                  <Text variant="caption" tone="secondary" tabular>
                    总额 ¥{fmtMoney(c.totalAmount)}
                  </Text>
                </View>
              </View>
            </SectionCard>

            <SectionCard title="基本信息" icon={FileSignature}>
              <KeyValueGroup
                divided
                items={[
                  { label: '往来主体', value: c.partyName || `往来方 #${c.partyId}` },
                  {
                    label: '责任部门 / 人',
                    value: `${c.deptName || '未分配'}${c.ownerName ? ` · ${c.ownerName}` : ''}`,
                  },
                  { label: '签订日期', value: c.signedDate || '—', tabular: true },
                  {
                    label: '合同周期',
                    value: `${c.startDate || '—'} 至 ${c.endDate || '—'}`,
                    tabular: true,
                  },
                  { label: '备注', value: c.remark, hideIfEmpty: true },
                ]}
              />
            </SectionCard>

            <SectionCard
              title="分期付款计划"
              icon={CalendarClock}
              meta={(c.plans?.length ?? 0) > 0 ? `${c.plans!.length} 期` : undefined}
              contentPadding={(c.plans?.length ?? 0) > 0 ? 'none' : 'md'}
            >
              {(c.plans ?? []).length === 0 ? (
                <Text variant="body-sm" tone="secondary">
                  暂无分期付款计划
                </Text>
              ) : (
                (c.plans ?? []).map((plan, idx) => (
                  <React.Fragment key={plan.id}>
                    {idx > 0 ? <Separator /> : null}
                    <RecordRow
                      icon={CalendarClock}
                      iconColor={colors.moduleFinance}
                      title={plan.stageName}
                      primaryValue={`¥ ${fmtMoney(plan.planAmount)}`}
                      subtitle={plan.remark || undefined}
                      meta={`计划付款日 ${plan.dueDate}`}
                      showChevron={false}
                    />
                  </React.Fragment>
                ))
              )}
            </SectionCard>
          </View>
        </>
      )}
    </ScreenScaffold>
  );
}
