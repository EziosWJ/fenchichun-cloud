import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { SegmentedControl, type SegmentedOption, Text } from '@/components/ui';
import {
  DetailHero,
  FloatingActionDock,
  GroupedList,
  KeyValueGroup,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SearchBar,
  SectionCard,
  StatusBadge,
  type DetailHeroMetric,
  type KeyValueItem,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  ConfirmDialog,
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
import type { GrainPermit, GrainTrip } from '@/features/grain-intake/types';
import { calcFinalNet } from '@/features/weighbridge/api';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type ExitTab = 'permit' | 'rejection';

const TAB_OPTIONS: readonly SegmentedOption<ExitTab>[] = [
  { value: 'permit', label: '出门证放行' },
  { value: 'rejection', label: '拒收退厂' },
];

const PAGE_SIZE = 20;

export default function GuardExitCheckScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();

  const params = useLocalSearchParams<{ trip?: string; rejected?: string }>();
  const initialTripId = Number(params.trip) || null;
  const [tab, setTab] = useState<ExitTab>(params.rejected === '1' ? 'rejection' : 'permit');
  const [keyword, setKeyword] = useState('');
  const [activeTripId, setActiveTripId] = useState<number | null>(initialTripId);
  const [openedFromList, setOpenedFromList] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const permitsQuery = useInfiniteQuery({
    queryKey: ['app-grain-permits', keyword],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchGrainPermits({ page: pageParam, pageSize: PAGE_SIZE, keyword }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + p.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    enabled: activeTripId === null && tab === 'permit',
  });

  const rejectionsQuery = useInfiniteQuery({
    queryKey: ['app-grain-rejections', keyword],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchGrainRejections({ page: pageParam, pageSize: PAGE_SIZE, keyword }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + p.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    enabled: activeTripId === null && tab === 'rejection',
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
      setOpenedFromList(false);
      toast.success(
        tab === 'rejection' ? '已登记拒收退厂' : '已登记确认出厂',
        '本趟流转单已完成门卫放行登记',
      );
      void qc.invalidateQueries({ queryKey: ['app-grain-permits'] });
      void qc.invalidateQueries({ queryKey: ['app-grain-rejections'] });
      void qc.invalidateQueries({ queryKey: ['app-grain-trips'] });
      void qc.invalidateQueries({ queryKey: ['app-grain-trip-detail'] });
    },
    onError: (err: Error) => toast.error('放行登记失败', err.message),
  });

  const permitItems = useMemo(
    () =>
      (permitsQuery.data?.pages.flatMap((p) => p.items) ?? []).filter((p) => !p.exitedAt),
    [permitsQuery.data],
  );
  const rejectionItems = useMemo(
    () =>
      (rejectionsQuery.data?.pages.flatMap((p) => p.items) ?? []).filter((t) => !t.exitedAt),
    [rejectionsQuery.data],
  );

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

  const handleBasisBack = () => {
    if (!openedFromList && initialTripId !== null && activeTripId === initialTripId) {
      safeBack(router);
      return;
    }
    setActiveTripId(null);
    setOpenedFromList(false);
  };

  if (activeTripId !== null) {
    const showHero = Boolean(basisDetail && !basisQuery.isLoading && !basisQuery.isError);
    const ticketNet = basisDetail?.ticket ? calcFinalNet(basisDetail.ticket.ticket) : '';
    const isVisual = basisDetail?.trip.inspectionMethod === 'visual';
    const effectiveInsp = basisDetail?.inspections.find(
      (ins) => ins.id === basisDetail.trip.effectiveInspectionId && ins.status === 'confirmed',
    );
    const inspConclusion = isVisual
      ? basisDetail?.trip.visualConclusion
      : effectiveInsp?.conclusion ?? basisDetail?.trip.effectiveConclusion;

    const heroMetrics: DetailHeroMetric[] = basisDetail
      ? [
          {
            label: '放行类型',
            value: tab === 'rejection' ? '拒收退厂' : '出门证放行',
            tone: tab === 'rejection' ? 'danger' : 'default',
          },
          {
            label: '磅单状态',
            value: basisDetail.ticket
              ? basisDetail.ticket.status === 'valid'
                ? '有效磅单'
                : '已作废'
              : '未关联',
            tone: ticketInvalid ? 'danger' : 'default',
          },
          {
            label: tab === 'rejection' ? '检验结论' : '出门证',
            value:
              tab === 'rejection'
                ? inspConclusion === 'reject'
                  ? '已拒收'
                  : '待核实'
                : basisDetail.permit?.status === 'approved'
                  ? '已审批'
                  : basisDetail.permit
                    ? '待审批'
                    : '未开具',
            tone: tab === 'rejection' ? 'danger' : 'default',
          },
        ]
      : [];

    const checkItems: KeyValueItem[] = basisDetail
      ? [
          {
            label: '放行方式',
            value: (
              <StatusBadge
                label={tab === 'rejection' ? '拒收退厂' : '出门证放行'}
                tone={tab === 'rejection' ? 'danger' : 'info'}
              />
            ),
          },
          {
            label: '流转单状态',
            value: (
              <StatusBadge
                label={
                  tripCancelled
                    ? '已作废'
                    : basisDetail.trip.exitedAt
                      ? '已出厂'
                      : '正常待放行'
                }
                tone={
                  tripCancelled ? 'danger' : basisDetail.trip.exitedAt ? 'neutral' : 'success'
                }
              />
            ),
          },
          {
            label: '检验结论',
            value: (
              <StatusBadge
                label={
                  inspConclusion === 'accept'
                    ? '接收'
                    : inspConclusion === 'reject'
                      ? '拒收'
                      : '待检验'
                }
                tone={
                  inspConclusion === 'accept'
                    ? 'success'
                    : inspConclusion === 'reject'
                      ? 'danger'
                      : 'warning'
                }
              />
            ),
          },
          ...(tab === 'permit'
            ? [
                {
                  label: '正式磅单',
                  value: (
                    <StatusBadge
                      label={
                        basisDetail.ticket
                          ? basisDetail.ticket.status === 'valid'
                            ? '有效磅单'
                            : '已作废'
                          : '未关联'
                      }
                      tone={
                        basisDetail.ticket
                          ? basisDetail.ticket.status === 'valid'
                            ? 'success'
                            : 'danger'
                          : 'warning'
                      }
                    />
                  ),
                },
                {
                  label: '出门证状态',
                  value: (
                    <StatusBadge
                      label={
                        basisDetail.permit?.status === 'approved'
                          ? '已审批生效'
                          : basisDetail.permit
                            ? '待审批'
                            : '未开具'
                      }
                      tone={
                        basisDetail.permit?.status === 'approved'
                          ? 'success'
                          : basisDetail.permit
                            ? 'warning'
                            : 'neutral'
                      }
                    />
                  ),
                },
              ]
            : []),
        ]
      : [];

    const infoItems: KeyValueItem[] = basisDetail
      ? [
          { label: '车牌号', value: basisDetail.trip.plate, tabular: true },
          { label: '流转单号', value: basisDetail.trip.number, tabular: true },
          { label: '厂区', value: basisDetail.trip.siteCode, tabular: true },
          {
            label: '送货物料',
            value: basisDetail.trip.materialName || basisDetail.trip.materialCode,
          },
          { label: '供应商', value: basisDetail.trip.partyName || '未核实供应商' },
          {
            label: '关联磅单',
            value: basisDetail.ticket
              ? `${basisDetail.ticket.ticket.ticketNo}（净重 ${ticketNet} 吨）`
              : '',
            tabular: true,
            hideIfEmpty: true,
          },
          {
            label: '出门证号',
            value: basisDetail.permit?.number ?? '',
            tabular: true,
            hideIfEmpty: true,
          },
          {
            label: '出厂时间',
            value: basisDetail.trip.exitedAt ? fmtDateTime(basisDetail.trip.exitedAt) : '',
            tabular: true,
            hideIfEmpty: true,
          },
          { label: '登记时间', value: fmtDateTime(basisDetail.trip.createdAt), tabular: true },
        ]
      : [];

    return (
      <ScreenScaffold
        branded={showHero}
        scroll
        footerStyle="dock"
        header={
          <PageHeader
            variant="sticky"
            tone={showHero ? 'navy' : 'default'}
            bordered={showHero}
            title="放行依据核验"
            onBack={handleBasisBack}
          />
        }
        footer={
          showHero && basisDetail ? (
            hasHoldWarning ? (
              <FloatingActionDock
                primary={{
                  label: '重新核验状态',
                  icon: RefreshCw,
                  loading: basisQuery.isRefetching,
                  disabled: isOffline || basisQuery.isRefetching,
                  onPress: () => void basisQuery.refetch(),
                }}
              />
            ) : !basisDetail.trip.exitedAt ? (
              <FloatingActionDock
                primary={{
                  label: tab === 'rejection' ? '登记拒收退厂' : '确认放行出厂',
                  destructive: tab === 'rejection',
                  icon: 'check',
                  loading: confirmMutation.isPending,
                  disabled: isOffline || !canRelease || confirmMutation.isPending,
                  onPress: () => setConfirmOpen(true),
                }}
              />
            ) : undefined
          ) : undefined
        }
        refreshing={basisQuery.isRefetching}
        onRefresh={() => void basisQuery.refetch()}
        banner={isOffline ? <OfflineBanner /> : null}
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
          <>
            <DetailHero
              eyebrow={`${basisDetail.trip.number} · ${basisDetail.trip.siteCode}`}
              title={basisDetail.trip.plate}
              primaryLabel={basisDetail.ticket ? '磅单净重' : undefined}
              primaryValue={basisDetail.ticket ? `${ticketNet} 吨` : undefined}
              statusSlot={
                hasHoldWarning ? (
                  <StatusBadge variant="frosted" label="暂缓放行" tone="warning" />
                ) : basisDetail.trip.exitedAt ? (
                  <StatusBadge variant="frosted" label="已登记出厂" tone="neutral" />
                ) : tab === 'rejection' ? (
                  <StatusBadge variant="frosted" label="拒收退厂" tone="danger" />
                ) : basisDetail.permit?.status === 'approved' ? (
                  <StatusBadge variant="frosted" label="允许放行" tone="success" />
                ) : (
                  <StatusBadge variant="frosted" label="待审批" tone="warning" />
                )
              }
              alertText={
                hasHoldWarning
                  ? basisDetail.ticketWarning ||
                    (tripCancelled ? '流转单已作废，禁止放行' : '关联磅单状态异常，暂缓放行')
                  : undefined
              }
              metrics={heroMetrics}
            />

            <View className="-mt-4 gap-3">
              <SectionCard title="放行依据核对" icon={ShieldCheck}>
                <View className="gap-3">
                  {hasHoldWarning ? (
                    <View className="flex-row items-start gap-3 rounded-xl bg-warning-subtle px-3.5 py-3">
                      <Clock size={20} color={colors.warningForeground} />
                      <View className="flex-1 gap-0.5">
                        <Text variant="body-sm" tone="warning" className="font-semibold">
                          暂缓放行
                        </Text>
                        <Text variant="caption" tone="secondary">
                          {basisDetail.ticketWarning ||
                            (tripCancelled ? '该流转单已作废' : '磅单未生效或已作废')}
                        </Text>
                      </View>
                    </View>
                  ) : basisDetail.trip.exitedAt ? (
                    <View className="flex-row items-center gap-3 rounded-xl bg-surface-secondary px-3.5 py-3">
                      <CheckCircle2 size={20} color={colors.foregroundSecondary} />
                      <Text variant="body-sm" tone="secondary" className="flex-1 font-medium">
                        该车已于 {fmtDateTime(basisDetail.trip.exitedAt)} 登记出厂
                      </Text>
                    </View>
                  ) : tab === 'rejection' ? (
                    <View className="flex-row items-start gap-3 rounded-xl bg-danger-subtle px-3.5 py-3">
                      <AlertTriangle size={20} color={colors.dangerForeground} />
                      <View className="flex-1 gap-0.5">
                        <Text variant="body-sm" tone="danger" className="font-semibold">
                          拒收退厂 · 依据齐全
                        </Text>
                        <Text variant="caption" tone="secondary">
                          请核对车牌后登记拒收退厂
                        </Text>
                      </View>
                    </View>
                  ) : basisDetail.permit?.status === 'approved' ? (
                    <View className="flex-row items-start gap-3 rounded-xl bg-success-subtle px-3.5 py-3">
                      <CheckCircle2 size={20} color={colors.successForeground} />
                      <View className="flex-1 gap-0.5">
                        <Text variant="body-sm" tone="success" className="font-semibold">
                          依据齐全，允许放行
                        </Text>
                        <Text variant="caption" tone="secondary">
                          正式磅单有效，出门证已审批
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <View className="flex-row items-start gap-3 rounded-xl bg-warning-subtle px-3.5 py-3">
                      <Clock size={20} color={colors.warningForeground} />
                      <View className="flex-1 gap-0.5">
                        <Text variant="body-sm" tone="warning" className="font-semibold">
                          出门证尚未审批
                        </Text>
                        <Text variant="caption" tone="secondary">
                          需等待库管审批后方可放行
                        </Text>
                      </View>
                    </View>
                  )}

                  <KeyValueGroup divided items={checkItems} />
                </View>
              </SectionCard>

              <SectionCard title="车辆与单据信息" icon={FileText}>
                <KeyValueGroup divided items={infoItems} />
              </SectionCard>
            </View>
          </>
        )}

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

  const renderPermitRow = ({ item: p }: { item: GrainPermit }) => (
    <RecordRow
      icon={ShieldCheck}
      iconColor={p.status === 'approved' ? colors.success : colors.warning}
      title={p.plate}
      badge={{
        label: p.status === 'approved' ? '出门证已批' : '待审批',
        tone: p.status === 'approved' ? 'success' : 'warning',
      }}
      subtitle={`证号 ${p.number} · 流转 ${p.tripNumber}`}
      meta={p.siteCode}
      metaRight={fmtDateTime(p.createdAt)}
      onPress={() => {
        setOpenedFromList(true);
        setActiveTripId(p.tripId);
      }}
    />
  );

  const renderRejectionRow = ({ item: t }: { item: GrainTrip }) => (
    <RecordRow
      icon={ShieldAlert}
      iconColor={colors.danger}
      title={t.plate}
      badge={{ label: '化验拒收', tone: 'danger' }}
      subtitle={`${t.materialName || t.materialCode} · ${t.partyName || '未核实供应商'}`}
      meta={`${t.number} · ${t.siteCode}`}
      metaRight={fmtDateTime(t.createdAt)}
      onPress={() => {
        setOpenedFromList(true);
        setActiveTripId(t.id);
      }}
    />
  );

  return (
    <ScreenScaffold
      branded
      scroll={false}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="出厂核验"
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className="gap-2 pb-1.5">
          <SearchBar
            appearance="navy"
            value={keyword}
            onChangeText={setKeyword}
            placeholder="搜车牌、出门证号、流转单号"
          />
          <SegmentedControl
            variant="navy"
            options={TAB_OPTIONS}
            value={tab}
            onChange={(v) => {
              setTab(v);
              setActiveTripId(null);
            }}
          />
        </View>
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {tab === 'permit' ? (
        <GroupedList
          data={permitItems}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderPermitRow}
          loading={permitsQuery.isLoading}
          error={
            permitsQuery.isError
              ? permitsQuery.error instanceof Error
                ? permitsQuery.error.message
                : '请检查网络后重试'
              : null
          }
          errorTitle="加载出门证失败"
          onRetry={() => void permitsQuery.refetch()}
          refreshing={permitsQuery.isRefetching && !permitsQuery.isFetchingNextPage}
          onRefresh={() => void permitsQuery.refetch()}
          hasNextPage={permitsQuery.hasNextPage}
          fetchingNextPage={permitsQuery.isFetchingNextPage}
          onEndReached={() => void permitsQuery.fetchNextPage()}
          total={permitItems.length}
          unit="辆"
          emptyTitle="暂无待放行出门证"
          emptyActionLabel={keyword ? '清空搜索' : undefined}
          onEmptyAction={keyword ? () => setKeyword('') : undefined}
        />
      ) : (
        <GroupedList
          data={rejectionItems}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderRejectionRow}
          loading={rejectionsQuery.isLoading}
          error={
            rejectionsQuery.isError
              ? rejectionsQuery.error instanceof Error
                ? rejectionsQuery.error.message
                : '请检查网络后重试'
              : null
          }
          errorTitle="加载拒收车辆失败"
          onRetry={() => void rejectionsQuery.refetch()}
          refreshing={rejectionsQuery.isRefetching && !rejectionsQuery.isFetchingNextPage}
          onRefresh={() => void rejectionsQuery.refetch()}
          hasNextPage={rejectionsQuery.hasNextPage}
          fetchingNextPage={rejectionsQuery.isFetchingNextPage}
          onEndReached={() => void rejectionsQuery.fetchNextPage()}
          total={rejectionItems.length}
          unit="辆"
          emptyTitle="暂无待核验拒收车辆"
          emptyActionLabel={keyword ? '清空搜索' : undefined}
          onEmptyAction={keyword ? () => setKeyword('') : undefined}
        />
      )}
    </ScreenScaffold>
  );
}
