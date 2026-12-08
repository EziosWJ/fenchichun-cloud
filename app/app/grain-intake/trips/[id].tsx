import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Input, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  PageHeader,
  ScreenScaffold,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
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
  fetchGrainTripDetail,
  formatGrainStageLabel,
  getGrainStageTone,
  runGrainTripAction,
} from '@/features/grain-intake/api';
import { calcFinalNet } from '@/features/weighbridge/api';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export default function GrainTripDetailScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{ id?: string }>();
  const tripId = Number(params.id ?? 0);

  const [unloadOpen, setUnloadOpen] = useState(false);
  const [unloadLocation, setUnloadLocation] = useState('');
  const [issueOpen, setIssueOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);

  const query = useQuery({
    queryKey: ['app-grain-trip-detail', tripId],
    queryFn: () => fetchGrainTripDetail(tripId),
    enabled: Number.isFinite(tripId) && tripId > 0,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['app-grain-trip-detail', tripId] });
    void qc.invalidateQueries({ queryKey: ['app-grain-trips'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-permits'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-rejections'] });
  };

  const unloadMutation = useMutation({
    mutationFn: () =>
      runGrainTripAction(tripId, 'confirm-unloading', {
        version: query.data!.trip.version,
        location: unloadLocation.trim(),
      }),
    onSuccess: () => {
      setUnloadOpen(false);
      setUnloadLocation('');
      toast.success('卸粮已确认', '已记录实际卸粮仓位与时间');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('确认卸粮失败', err.message),
  });

  const issueMutation = useMutation({
    mutationFn: () =>
      runGrainTripAction(tripId, 'issue-permit', {
        version: query.data!.trip.version,
      }),
    onSuccess: () => {
      setIssueOpen(false);
      toast.success('出门证已开具', '请继续审批出门证或通知门卫核验');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('开具出门证失败', err.message),
  });

  const approveMutation = useMutation({
    mutationFn: () =>
      runGrainTripAction(tripId, 'approve-permit', {
        version: query.data!.trip.version,
        permitId: query.data!.permit!.id,
      }),
    onSuccess: () => {
      setApproveOpen(false);
      toast.success('出门证已审批', '门卫现在可以核验放行');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('审批出门证失败', err.message),
  });

  const detail = query.data;
  const trip = detail?.trip;

  const canConfirmUnload =
    Boolean(trip) &&
    !trip!.unloadedAt &&
    !trip!.exitedAt &&
    trip!.effectiveConclusion === 'accept';

  const canIssuePermit =
    Boolean(trip && detail) &&
    !detail!.permit &&
    !trip!.exitedAt &&
    Boolean(trip!.ticketConfirmedAt) &&
    trip!.effectiveConclusion === 'accept';

  const canApprovePermit =
    Boolean(trip && detail?.permit) &&
    detail!.permit!.status === 'pending' &&
    !trip!.exitedAt;

  return (
    <ScreenScaffold
      scroll
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="流转单详情"
        subtitle={trip ? trip.number : '化验、磅单、出门证与操作时间线'}
        onBack={() => router.back()}
      />

      {query.isLoading ? (
        <LoadingState message="正在加载流转单详情..." />
      ) : query.isError || !detail || !trip ? (
        <ErrorState
          title="加载失败"
          message={query.error instanceof Error ? query.error.message : '流转单不存在或无权查看'}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <View className="gap-5 pb-6">
          {/* 顶部概况 */}
          <View className="rounded-2xl border border-border bg-surface p-4 gap-3">
            <View className="flex-row items-center justify-between gap-2">
              <View>
                <Text variant="title" tabular>{trip.plate}</Text>
                <Text variant="caption" tone="secondary" tabular className="mt-0.5">
                  {trip.number} · {trip.siteCode}
                </Text>
              </View>
              <StatusBadge
                label={formatGrainStageLabel(
                  trip.stage || (trip.exitedAt ? 'exited' : ''),
                  trip.inspectionMethod,
                )}
                tone={getGrainStageTone(trip.stage || '', trip.exitedAt)}
              />
            </View>

            <Separator />

            <View className="gap-2">
              <Row label="送货物料" value={trip.materialName || trip.materialCode} />
              <Row label="供应商" value={trip.partyName || '未核实供应商'} />
              <Row label="检验方式" value={trip.inspectionMethod === 'visual' ? '目测' : '化验'} />
              {trip.unloadingLocation ? (
                <Row label="卸粮仓位" value={trip.unloadingLocation} />
              ) : null}
              {trip.driver || trip.driverPhone ? (
                <Row label="司机 / 电话" value={`${trip.driver || '-'} ${trip.driverPhone || ''}`.trim()} />
              ) : null}
              {trip.contractNo ? <Row label="关联合同" value={trip.contractNo} tabular /> : null}
              <Row label="登记时间" value={fmtDateTime(trip.createdAt)} tabular />
            </View>
          </View>

          {detail.ticketWarning ? (
            <View className="flex-row items-start gap-2.5 rounded-2xl border border-warning-border bg-warning-subtle p-4">
              <AlertTriangle size={18} color={colors.warningForeground} />
              <Text variant="body-sm" tone="warning" className="flex-1">
                {detail.ticketWarning}
              </Text>
            </View>
          ) : null}

          {/* 检验记录 */}
          <View>
            <SectionHeader title="检验记录" />
            {trip.inspectionMethod === 'visual' ? (
              <View className="rounded-2xl border border-border bg-surface p-4 gap-1.5">
                <View className="flex-row items-center justify-between">
                  <Text variant="body-strong">现场目测</Text>
                  <StatusBadge
                    label={
                      trip.visualConclusion === 'accept'
                        ? '接收'
                        : trip.visualConclusion === 'reject'
                          ? '拒收'
                          : '待目测'
                    }
                    tone={
                      trip.visualConclusion === 'accept'
                        ? 'success'
                        : trip.visualConclusion === 'reject'
                          ? 'danger'
                          : 'warning'
                    }
                  />
                </View>
                {trip.visualReason ? (
                  <Text variant="caption" tone="secondary">说明：{trip.visualReason}</Text>
                ) : null}
              </View>
            ) : detail.inspections.length === 0 ? (
              <EmptyState title="暂无化验单" description="等待化验室录入化验结果。" />
            ) : (
              <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                {detail.inspections.map((ins, idx) => {
                  const isEffective = ins.id === trip.effectiveInspectionId;
                  return (
                    <React.Fragment key={ins.id}>
                      {idx > 0 ? <Separator /> : null}
                      <View className="p-4 gap-1.5">
                        <View className="flex-row items-center justify-between gap-2">
                          <View className="flex-row items-center gap-2">
                            <Text variant="body-strong" tabular>
                              {ins.sampleCode || `化验单 #${ins.id}`}
                            </Text>
                            {isEffective ? <StatusBadge label="生效" tone="brand" /> : null}
                          </View>
                          <StatusBadge
                            label={ins.conclusion === 'accept' ? '接收' : ins.conclusion === 'reject' ? '拒收' : ins.conclusion}
                            tone={ins.conclusion === 'accept' ? 'success' : ins.conclusion === 'reject' ? 'danger' : 'neutral'}
                          />
                        </View>
                        <Text variant="caption" tone="secondary" tabular>
                          水分：{ins.moisture || '-'} · 容量：{ins.bulkDensity || '-'}
                        </Text>
                        {ins.reason ? (
                          <Text variant="caption" tone="secondary">说明：{ins.reason}</Text>
                        ) : null}
                      </View>
                    </React.Fragment>
                  );
                })}
              </View>
            )}
          </View>

          {/* 关联磅单 */}
          <View>
            <SectionHeader title="关联磅单" />
            {!detail.ticket ? (
              <EmptyState title="尚未关联磅单" description="车辆完成回磅同步后会自动关联正式磅单。" />
            ) : (
              <View className="rounded-2xl border border-border bg-surface p-4 gap-2">
                <View className="flex-row items-center justify-between">
                  <Text variant="body-strong" tabular>{detail.ticket.ticket.ticketNo}</Text>
                  <StatusBadge
                    label={detail.ticket.status === 'void' ? '已作废' : '有效磅单'}
                    tone={detail.ticket.status === 'void' ? 'danger' : 'success'}
                  />
                </View>
                <Text variant="caption" tone="secondary" tabular>
                  毛重 {detail.ticket.ticket.finalGross}t · 皮重 {detail.ticket.ticket.finalTare}t · 扣重 {detail.ticket.ticket.netAdjustment || '0.00'}t · 净重 {calcFinalNet(detail.ticket.ticket)}t
                </Text>
              </View>
            )}
          </View>

          {/* 出门证 */}
          {detail.permit ? (
            <View>
              <SectionHeader title="出门证" />
              <View className="rounded-2xl border border-border bg-surface p-4 gap-1.5">
                <View className="flex-row items-center justify-between">
                  <Text variant="body-strong" tabular>{detail.permit.number}</Text>
                  <StatusBadge
                    label={detail.permit.status === 'approved' ? '已审批' : '待审批'}
                    tone={detail.permit.status === 'approved' ? 'success' : 'warning'}
                  />
                </View>
                <Text variant="caption" tone="secondary" tabular>
                  开具：{fmtDateTime(detail.permit.createdAt)}
                  {detail.permit.approvedAt ? ` · 审批：${fmtDateTime(detail.permit.approvedAt)}` : ''}
                </Text>
              </View>
            </View>
          ) : null}

          {/* 操作时间线 */}
          <View>
            <SectionHeader title="流转日志" />
            <View className="rounded-2xl border border-border bg-surface p-4">
              {detail.events.length === 0 ? (
                <Text variant="body-sm" tone="secondary">暂无流转日志</Text>
              ) : (
                detail.events.map((ev, idx, arr) => {
                  const isLast = idx === arr.length - 1;
                  return (
                    <View key={ev.id} className="flex-row gap-3">
                      <View className="items-center">
                        <View className="h-6 w-6 items-center justify-center rounded-full border border-success-border bg-success-subtle">
                          <Check size={12} color={colors.successForeground} />
                        </View>
                        {!isLast ? <View className="my-1 w-[1px] flex-1 bg-border" /> : null}
                      </View>
                      <View className={cn('flex-1 gap-0.5', !isLast && 'pb-4')}>
                        <View className="flex-row items-center justify-between gap-2">
                          <Text variant="body-sm" className="font-medium flex-1">
                            {ev.description}
                          </Text>
                          <Text variant="caption" tone="tertiary" tabular>
                            {fmtDateTime(ev.createdAt)}
                          </Text>
                        </View>
                        {ev.actorName ? (
                          <Text variant="caption" tone="secondary">经办：{ev.actorName}</Text>
                        ) : null}
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </View>

          {/* 闭环动作 */}
          {(canConfirmUnload || canIssuePermit || canApprovePermit) ? (
            <View className="gap-2.5">
              {canConfirmUnload ? (
                <Button
                  disabled={isOffline}
                  onPress={() => {
                    setUnloadLocation('');
                    setUnloadOpen(true);
                  }}
                >
                  确认卸粮完成
                </Button>
              ) : null}
              {canIssuePermit ? (
                <Button disabled={isOffline} onPress={() => setIssueOpen(true)}>
                  开具出门证
                </Button>
              ) : null}
              {canApprovePermit ? (
                <Button disabled={isOffline} onPress={() => setApproveOpen(true)}>
                  审批出门证
                </Button>
              ) : null}
            </View>
          ) : null}
        </View>
      )}

      <BottomSheetModal
        visible={unloadOpen}
        title="确认卸粮完成"
        onClose={() => setUnloadOpen(false)}
      >
        <View className="gap-4 pb-4">
          <Input
            value={unloadLocation}
            onChangeText={setUnloadLocation}
            placeholder="请输入实际卸粮仓位（如：3号红高粱平房仓）"
          />
          <View className="flex-row gap-3">
            <Button variant="outline" className="flex-1" onPress={() => setUnloadOpen(false)}>
              取消
            </Button>
            <Button
              className="flex-1"
              loading={unloadMutation.isPending}
              onPress={() => {
                if (!unloadLocation.trim()) {
                  toast.warning('请填写仓位', '请填写实际卸粮地点');
                  return;
                }
                unloadMutation.mutate();
              }}
            >
              确认卸完
            </Button>
          </View>
        </View>
      </BottomSheetModal>

      <ConfirmDialog
        visible={issueOpen}
        title="开具出门证"
        description="确认根据当前有效磅单和检验记录开具出门证吗？"
        confirmLabel="确认开证"
        loading={issueMutation.isPending}
        onCancel={() => setIssueOpen(false)}
        onConfirm={() => issueMutation.mutate()}
      />

      <ConfirmDialog
        visible={approveOpen}
        title="审批出门证"
        description="审批通过后门卫即可核验车辆出厂放行。"
        confirmLabel="审批通过"
        loading={approveMutation.isPending}
        onCancel={() => setApproveOpen(false)}
        onConfirm={() => approveMutation.mutate()}
      />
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
