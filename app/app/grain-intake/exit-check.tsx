import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter,useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronRight, Clock } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, SegmentedControl, type SegmentedOption, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  PageHeader,
  ScreenScaffold,
  SearchBar,
  StatusBadge,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { fmtDateTime } from '@/features/finance/format';
import {
  fetchExitBasis,
  fetchGrainPermits,
  fetchGrainRejections,
  runGrainTripAction,
} from '@/features/grain-intake/api';
import { calcFinalNet } from '@/features/weighbridge/api';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type ExitTab = 'permit' | 'rejection';

const TAB_OPTIONS: SegmentedOption<ExitTab>[] = [
  { value: 'permit', label: '出门证放行' },
  { value: 'rejection', label: '拒收退厂' },
];

export default function GuardExitCheckScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();

  const params=useLocalSearchParams<{trip?:string;rejected?:string}>();
  const [tab, setTab] = useState<ExitTab>(params.rejected==='1'?'rejection':'permit');
  const [keyword, setKeyword] = useState('');
  const [activeTripId, setActiveTripId] = useState<number | null>(Number(params.trip)||null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const permitsQuery = useQuery({
    queryKey: ['app-grain-permits', keyword],
    queryFn: () => fetchGrainPermits({ page: 1, pageSize: 30, keyword }),
    enabled: tab === 'permit',
  });

  const rejectionsQuery = useQuery({
    queryKey: ['app-grain-rejections', keyword],
    queryFn: () => fetchGrainRejections({ page: 1, pageSize: 30, keyword }),
    enabled: tab === 'rejection',
  });

  const basisQuery = useQuery({
    queryKey: ['app-grain-exit-basis', activeTripId ?? 0],
    queryFn: () => fetchExitBasis(activeTripId!),
    enabled: Boolean(activeTripId),
  });

  const confirmMutation = useMutation({
    mutationFn: () => {
      const detail = basisQuery.data!;
      const trip = detail.trip;
      if (tab === 'rejection') {
        const eff =
          detail.inspections.find((ins) => ins.id === trip.effectiveInspectionId) ??
          detail.inspections[0];
        return runGrainTripAction(trip.id, 'confirm-exit', {
          version: trip.version,
          basis: 'rejection',
          ...(eff ? { inspectionId: eff.id, inspectionVersion: eff.version } : {}),
        });
      }
      return runGrainTripAction(trip.id, 'confirm-exit', {
        version: trip.version,
        basis: 'permit',
        permitId: detail.permit?.id,
      });
    },
    onSuccess: () => {
      setConfirmOpen(false);
      setActiveTripId(null);
      toast.success(
        tab === 'rejection' ? '已登记拒收退厂' : '已登记确认出厂',
        '本趟流转单已完成门卫放行登记',
      );
      void qc.invalidateQueries({ queryKey: ['app-grain-permits'] });
      void qc.invalidateQueries({ queryKey: ['app-grain-rejections'] });
      void qc.invalidateQueries({ queryKey: ['app-grain-trips'] });
    },
    onError: (err: Error) => toast.error('放行登记失败', err.message),
  });

  const permitItems = useMemo(
    () => (permitsQuery.data?.items ?? []).filter((p) => !p.exitedAt),
    [permitsQuery.data?.items],
  );
  const rejectionItems = useMemo(
    () => (rejectionsQuery.data?.items ?? []).filter((t) => !t.exitedAt),
    [rejectionsQuery.data?.items],
  );

  const activeQuery = tab === 'permit' ? permitsQuery : rejectionsQuery;
  const listCount = tab === 'permit' ? permitItems.length : rejectionItems.length;

  const basisDetail = basisQuery.data;
  const ticketInvalid =
    tab === 'permit' && Boolean(basisDetail?.ticket && basisDetail.ticket.status !== 'valid');
  const tripCancelled = Boolean(basisDetail?.trip.cancelledAt);
  const hasHoldWarning = ticketInvalid || tripCancelled;
  const canRelease =
    Boolean(basisDetail) &&
    !hasHoldWarning &&
    !basisDetail!.trip.exitedAt &&
    (tab === 'rejection' || basisDetail!.permit?.status === 'approved');

  return (
    <ScreenScaffold
      scroll
      refreshing={activeQuery.isRefetching}
      onRefresh={() => void activeQuery.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="出厂核验"
        onBack={() => safeBack(router)}
      />

      <SearchBar
        value={keyword}
        onChangeText={setKeyword}
        placeholder="搜车牌、出门证号、流转单号..."
        className="mb-3"
      />

      <SegmentedControl
        variant="brand"
        options={TAB_OPTIONS}
        value={tab}
        onChange={(v) => {
          setTab(v);
          setActiveTripId(null);
        }}
        className="mb-4"
      />

      {activeQuery.isLoading ? (
        <LoadingState message="正在查询待核验车辆..." />
      ) : activeQuery.isError ? (
        <ErrorState
          title="加载失败"
          message={activeQuery.error instanceof Error ? activeQuery.error.message : '请稍后重试'}
          onRetry={() => void activeQuery.refetch()}
        />
      ) : listCount === 0 ? (
        <EmptyState
          title={tab === 'permit' ? '暂无待放行出门证' : '暂无待核验拒收车辆'}
          description="库管开具审批出门证或化验拒收后，待出厂车辆将出现在此处。"
        />
      ) : (
        <View className="overflow-hidden rounded-2xl border border-border bg-surface">
          {tab === 'permit'
            ? permitItems.map((p, idx) => (
                <React.Fragment key={p.id}>
                  {idx > 0 ? <Separator /> : null}
                  <Pressable
                    onPress={() => setActiveTripId(p.tripId)}
                    accessibilityRole="button"
                    className="flex-row items-center justify-between gap-3 p-4 active:bg-surface-secondary"
                  >
                    <View className="flex-1 gap-1">
                      <View className="flex-row items-center gap-2">
                        <Text variant="title-sm" tabular>{p.plate}</Text>
                        <StatusBadge
                          label={p.status === 'approved' ? '出门证已批' : '待审批'}
                          tone={p.status === 'approved' ? 'success' : 'warning'}
                        />
                      </View>
                      <Text variant="caption" tone="secondary" tabular>
                        证号 {p.number} · 流转 {p.tripNumber} · {p.siteCode}
                      </Text>
                      <Text variant="caption" tone="tertiary" tabular>
                        开具时间：{fmtDateTime(p.createdAt)}
                      </Text>
                    </View>
                    <ChevronRight size={16} color={colors.foregroundTertiary} />
                  </Pressable>
                </React.Fragment>
              ))
            : rejectionItems.map((t, idx) => (
                <React.Fragment key={t.id}>
                  {idx > 0 ? <Separator /> : null}
                  <Pressable
                    onPress={() => setActiveTripId(t.id)}
                    accessibilityRole="button"
                    className="flex-row items-center justify-between gap-3 p-4 active:bg-surface-secondary"
                  >
                    <View className="flex-1 gap-1">
                      <View className="flex-row items-center gap-2">
                        <Text variant="title-sm" tabular>{t.plate}</Text>
                        <StatusBadge label="化验拒收" tone="danger" />
                      </View>
                      <Text variant="body-sm" className="font-medium">
                        {t.materialName || t.materialCode} · {t.partyName || '-'}
                      </Text>
                      <Text variant="caption" tone="secondary" tabular>
                        {t.number} · {t.siteCode} · {fmtDateTime(t.createdAt)}
                      </Text>
                    </View>
                    <ChevronRight size={16} color={colors.foregroundTertiary} />
                  </Pressable>
                </React.Fragment>
              ))}
        </View>
      )}

      <BottomSheetModal
        visible={activeTripId !== null}
        title="放行依据核验"
        onClose={() => setActiveTripId(null)}
      >
        {basisQuery.isLoading ? (
          <LoadingState message="正在核验放行依据..." />
        ) : basisQuery.isError || !basisDetail ? (
          <ErrorState
            title="核验失败"
            message={basisQuery.error instanceof Error ? basisQuery.error.message : '请稍后重试'}
            onRetry={() => void basisQuery.refetch()}
          />
        ) : (
          <View className="gap-4 pb-4">
            {hasHoldWarning ? (
              <View className="items-center rounded-xl border border-warning-border bg-warning-subtle px-4 py-5">
                <Clock size={32} color={colors.warningForeground} />
                <Text variant="title-sm" tone="warning" className="mt-2">
                  暂缓放行
                </Text>
                <Text variant="body-sm" tone="secondary" className="mt-1 text-center">
                  {basisDetail.ticketWarning}
                </Text>
              </View>
            ) : tab === 'rejection' ? (
              <View className="items-center rounded-xl border border-danger-border bg-danger-subtle px-4 py-5">
                <AlertTriangle size={32} color={colors.dangerForeground} />
                <Text variant="title-sm" tone="danger" className="mt-2">
                  拒收退厂 · 核验通过
                </Text>
                <Text variant="body-sm" tone="secondary" className="mt-1 text-center">
                  有效拒收依据齐全，核对车牌后可登记拒收退厂离场。
                </Text>
              </View>
            ) : (
              <View className="items-center rounded-xl border border-success-border bg-success-subtle px-4 py-5">
                <CheckCircle2 size={32} color={colors.successForeground} />
                <Text variant="title-sm" tone="success" className="mt-2">
                  {basisDetail.permit?.status === 'approved' ? '依据齐全，允许放行' : '出门证尚未审批'}
                </Text>
                <Text variant="body-sm" tone="secondary" className="mt-1 text-center">
                  {basisDetail.permit?.status === 'approved'
                    ? '云端已确认有效正式磅单与已审批出门证'
                    : '请等待库管审批出门证后再放行'}
                </Text>
              </View>
            )}

            <View className="rounded-xl border border-border bg-surface p-4 gap-2">
              <BasisRow label="车牌号" value={basisDetail.trip.plate} tabular />
              <BasisRow label="流转单号" value={basisDetail.trip.number} tabular />
              <BasisRow
                label="物料 / 供应商"
                value={`${basisDetail.trip.materialName || basisDetail.trip.materialCode} · ${basisDetail.trip.partyName || '-'}`}
              />
              {basisDetail.ticket ? (
                <BasisRow
                  label="关联磅单"
                  value={`${basisDetail.ticket.ticket.ticketNo}（净重 ${calcFinalNet(basisDetail.ticket.ticket)} 吨）`}
                  tabular
                />
              ) : null}
              {basisDetail.permit ? (
                <BasisRow label="出门证号" value={basisDetail.permit.number} tabular />
              ) : null}
            </View>

            {hasHoldWarning ? (
              <Button variant="secondary" onPress={() => void basisQuery.refetch()}>
                重新核验状态
              </Button>
            ) : (
              <Button
                variant={tab === 'rejection' ? 'destructive' : 'primary'}
                disabled={isOffline || !canRelease || confirmMutation.isPending}
                onPress={() => setConfirmOpen(true)}
              >
                {tab === 'rejection' ? '登记拒收退厂' : '登记确认出厂'}
              </Button>
            )}
          </View>
        )}
      </BottomSheetModal>

      <ConfirmDialog
        visible={confirmOpen}
        title={tab === 'rejection' ? '确认登记拒收退厂？' : '确认车辆已出厂？'}
        description="确认后将登记实际出厂时间，每趟流转单只能确认一次，操作不可撤销。"
        confirmLabel={tab === 'rejection' ? '确认退厂' : '确认出厂'}
        destructive={tab === 'rejection'}
        loading={confirmMutation.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => confirmMutation.mutate()}
      />
    </ScreenScaffold>
  );
}

function BasisRow({ label, value, tabular = false }: { label: string; value: string; tabular?: boolean }) {
  return (
    <View className="flex-row items-start justify-between gap-4">
      <Text variant="body-sm" tone="secondary">{label}</Text>
      <Text variant="body-sm" tabular={tabular} className="flex-1 text-right font-medium">{value}</Text>
    </View>
  );
}
