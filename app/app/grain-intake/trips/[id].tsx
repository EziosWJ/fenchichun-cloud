import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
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
import { DeductionItems, DeductionPreview } from '@/features/grain-intake/DeductionPreview';
import {
  createInspection,
  fetchGranaries,
  fetchGrainTripDetail,
  fetchTicketCandidates,
  fetchUnlinkedInspections,
  formatGrainStageLabel,
  getGrainStageTone,
  runGrainTripAction,
  sanitizeDecimalInput,
  validateLabMetrics,
  voidInspection,
  type GrainTripActionName,
} from '@/features/grain-intake/api';
import type { GrainCommandPayload, TicketCandidate } from '@/features/grain-intake/types';
import { calcFinalNet } from '@/features/weighbridge/api';
import { beijingClockOf, beijingDateOf } from '@/features/weighbridge/time';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { canAccessModule } from '@/services/permissions';
import { useAuthStore } from '@/stores/auth';

type ReasonSheet = {
  title: string;
  placeholder: string;
  onConfirm: (reason: string) => Promise<void>;
} | null;

function formatCandidateTimestamp(iso?: string): string {
  const date = beijingDateOf(iso);
  const clock = beijingClockOf(iso);
  if (!date || !clock) return '—';
  return `${date.slice(5)} ${clock}`;
}

function getCandidateDifferences(
  candidate: TicketCandidate,
  tripMaterialCode?: string,
  tripMaterialName?: string,
  tripPartyCode?: string,
  tripPartyName?: string,
): string[] {
  const diffs: string[] = [...(candidate.differences ?? [])];
  if (
    tripMaterialCode &&
    candidate.materialCode &&
    candidate.materialCode !== tripMaterialCode &&
    !diffs.some((d) => d.includes('粮种') || d.includes('物料'))
  ) {
    diffs.push(
      `粮种：${tripMaterialName || tripMaterialCode} → ${candidate.materialName || candidate.materialCode}`,
    );
  }
  if (
    candidate.partyCode &&
    candidate.partyCode !== (tripPartyCode || '') &&
    !diffs.some((d) => d.includes('供应商'))
  ) {
    diffs.push(
      `供应商：${tripPartyName || tripPartyCode || '未核实供应商'} → ${candidate.partyName || candidate.partyCode}`,
    );
  }
  return diffs;
}

export default function GrainTripDetailScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const canEditTrip = canAccessModule(user, permissions, { requiredPermissions: ['grain-intake:trip-edit'] });
  const canVisual = canAccessModule(user, permissions, { requiredPermissions: ['grain-intake:visual'] });
  const canInspect = canAccessModule(user, permissions, { requiredPermissions: ['laboratory:inspect'] });
  const canUnload = canAccessModule(user, permissions, { requiredPermissions: ['grain-intake:unload'] });
  const canTicket = canAccessModule(user, permissions, { requiredPermissions: ['grain-intake:ticket'] });
  const canIssue = canAccessModule(user, permissions, { requiredPermissions: ['grain-intake:issue-permit'] });
  const canApprove = canAccessModule(user, permissions, { requiredPermissions: ['grain-intake:approve-permit'] });
  const params = useLocalSearchParams<{ id?: string }>();
  const tripId = Number(params.id ?? 0);

  const [unloadOpen, setUnloadOpen] = useState(false);
  const [unloadLocation, setUnloadLocation] = useState('');
  const [ticketSheetOpen, setTicketSheetOpen] = useState(false);
  const [syncFromTicket, setSyncFromTicket] = useState(false);
  const [pendingCandidate, setPendingCandidate] = useState<{
    candidate: TicketCandidate;
    diffs: string[];
  } | null>(null);
  const [visualOpen, setVisualOpen] = useState(false);
  const [visualConclusion, setVisualConclusion] = useState<'accept' | 'reject'>('accept');
  const [visualReason, setVisualReason] = useState('');
  const [labOpen, setLabOpen] = useState(false);
  const [labMoisture, setLabMoisture] = useState('');
  const [labBulkDensity, setLabBulkDensity] = useState('');
  const [labConclusion, setLabConclusion] = useState<'accept' | 'reject'>('accept');
  const [labReason, setLabReason] = useState('');
  const [issueOpen, setIssueOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [reasonSheet, setReasonSheet] = useState<ReasonSheet>(null);
  const [reasonInput, setReasonInput] = useState('');

  const query = useQuery({
    queryKey: ['app-grain-trip-detail', tripId],
    queryFn: () => fetchGrainTripDetail(tripId),
    enabled: Number.isFinite(tripId) && tripId > 0,
  });

  const detail = query.data;
  const trip = detail?.trip;
  const permit = detail?.permit;
  const isFinalLocked = Boolean(trip?.exitedAt || trip?.cancelledAt);
  const hasActivePermit = Boolean(permit && permit.status !== 'revoked');

  const granariesQuery = useQuery({
    queryKey: ['app-grain-granaries'],
    queryFn: fetchGranaries,
    enabled: unloadOpen,
  });

  const candidatesQuery = useQuery({
    queryKey: ['app-grain-ticket-candidates', tripId, trip?.version],
    queryFn: () => fetchTicketCandidates(tripId),
    enabled: ticketSheetOpen && Boolean(trip),
  });

  const unlinkedQuery = useQuery({
    queryKey: ['app-lab-unlinked-detail', trip?.siteCode, trip?.plate, trip?.version],
    queryFn: () => fetchUnlinkedInspections({ siteCode: trip!.siteCode, plate: trip!.plate }),
    enabled: Boolean(trip && trip.inspectionMethod === 'lab' && !trip.effectiveInspectionId && !isFinalLocked && !hasActivePermit),
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['app-grain-trip-detail', tripId] });
    void qc.invalidateQueries({ queryKey: ['app-grain-trips'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-permits'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-rejections'] });
  };

  const cmdMutation = useMutation({
    mutationFn: ({ action, payload }: { action: GrainTripActionName; payload: Omit<GrainCommandPayload, 'version'> }) =>
      runGrainTripAction(tripId, action, { version: query.data!.trip.version, ...payload }),
    onSuccess: () => {
      toast.success('办理成功');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('操作失败', err.message),
  });

  const labCreateMutation = useMutation({
    mutationFn: () =>
      createInspection({
        tripId,
        moisture: labMoisture.trim(),
        bulkDensity: labBulkDensity.trim(),
        conclusion: labConclusion,
        reason: labConclusion === 'reject' ? labReason.trim() : '',
      }),
    onSuccess: () => {
      setLabOpen(false);
      setLabMoisture('');
      setLabBulkDensity('');
      setLabReason('');
      toast.success('化验结果已录入并生效');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('录入化验失败', err.message),
  });

  const effective = detail?.inspections.find((i) => i.id === trip?.effectiveInspectionId && i.status === 'confirmed');
  const visual = trip?.inspectionMethod === 'visual';
  const inspReady = visual ? trip?.visualConclusion === 'accept' : effective?.conclusion === 'accept';
  const inspRejected = visual ? trip?.visualConclusion === 'reject' : effective?.conclusion === 'reject';
  const unloadReady = Boolean(trip?.unloadedAt && trip?.unloadingLocation);
  const ticketReady = Boolean(trip?.ticketId && detail?.ticket && detail.ticket.status === 'valid');

  const canIssuePermit = Boolean(canIssue && trip && !isFinalLocked && !hasActivePermit && inspReady && unloadReady && ticketReady);
  const canApprovePermit = Boolean(canApprove && trip && permit && permit.status === 'pending' && !isFinalLocked);

  const openReason = (title: string, placeholder: string, onConfirm: (reason: string) => Promise<void>) => {
    setReasonInput('');
    setReasonSheet({ title, placeholder, onConfirm });
  };

  const labMetrics = validateLabMetrics(labMoisture, labBulkDensity);
  const warnings = trip?.warnings?.length ? trip.warnings : detail?.ticketWarning ? [detail.ticketWarning] : [];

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
        onBack={() => safeBack(router, '/grain-intake/flow')}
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
        <View className="gap-5 pb-8">
          {/* 顶部概况 */}
          <View className="gap-3 rounded-2xl border border-border bg-surface p-4">
            <View className="flex-row items-center justify-between gap-2">
              <View>
                <Text variant="title" tabular>{trip.plate}</Text>
                <Text variant="caption" tone="secondary" tabular className="mt-0.5">
                  {trip.number} · {trip.siteCode}
                </Text>
              </View>
              <StatusBadge
                label={formatGrainStageLabel(
                  trip.mainStage || trip.stage || (trip.exitedAt ? 'exited' : ''),
                  trip.inspectionMethod,
                )}
                tone={getGrainStageTone(trip.mainStage || trip.stage || '', trip.exitedAt)}
              />
            </View>

            <Separator />

            <View className="gap-2">
              <Row label="送货物料" value={trip.materialName || trip.materialCode} />
              <Row label="供应商" value={trip.partyName || '未核实供应商'} />
              <Row label="检验方式" value={visual ? '目测' : '化验'} />
              {trip.unloadingLocation ? <Row label="卸粮仓位" value={trip.unloadingLocation} /> : null}
              {trip.driver || trip.driverPhone ? (
                <Row label="司机 / 电话" value={`${trip.driver || '-'} ${trip.driverPhone || ''}`.trim()} />
              ) : null}
              {trip.contractNo ? <Row label="关联合同" value={trip.contractNo} tabular /> : null}
              <Row label="登记时间" value={fmtDateTime(trip.createdAt)} tabular />
            </View>

            {!isFinalLocked && canEditTrip ? (
              <View className="flex-row gap-2 pt-1">
                {!hasActivePermit ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    disabled={isOffline}
                    onPress={() => router.push(`/grain-intake/register?tripId=${trip.id}` as Href)}
                  >
                    更正登记
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="destructive"
                  className="flex-1"
                  disabled={isOffline}
                  onPress={() =>
                    openReason('作废流转单', '请输入作废原因（如重复登记、司机临时退货等）', async (reason) => {
                      await cmdMutation.mutateAsync({ action: 'cancel', payload: { reason } });
                    })
                  }
                >
                  作废流转单
                </Button>
              </View>
            ) : null}
          </View>

          {trip.cancelledAt ? (
            <View className="rounded-2xl border border-border bg-surface-secondary p-4">
              <Text variant="body-strong">流转单已作废</Text>
              {trip.cancelReason ? (
                <Text variant="caption" tone="secondary" className="mt-1">原因：{trip.cancelReason}</Text>
              ) : null}
            </View>
          ) : null}

          {warnings.length > 0 ? (
            <View className="flex-row items-start gap-2.5 rounded-2xl border border-warning-border bg-warning-subtle p-4">
              <AlertTriangle size={18} color={colors.warningForeground} />
              <Text variant="body-sm" tone="warning" className="flex-1">
                异常提醒（不阻断办理）：{warnings.join('；')}
              </Text>
            </View>
          ) : null}

          {/* 1. 检验记录 */}
          <View className="gap-2">
            <SectionHeader title={visual ? '1. 现场目测' : '1. 化验检验'} />
            {visual ? (
              <View className="gap-2 rounded-2xl border border-border bg-surface p-4">
                <View className="flex-row items-center justify-between">
                  <Text variant="body-strong">目测结论</Text>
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
                {!isFinalLocked && !hasActivePermit && canVisual ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isOffline}
                    onPress={() => {
                      setVisualConclusion(trip.visualConclusion === 'reject' ? 'reject' : 'accept');
                      setVisualReason(trip.visualReason || '');
                      setVisualOpen(true);
                    }}
                  >
                    {trip.visualConclusion ? '更正目测结论' : '记录目测结论'}
                  </Button>
                ) : null}
              </View>
            ) : effective ? (
              <View className="gap-2 rounded-2xl border border-border bg-surface p-4">
                <View className="flex-row items-center justify-between">
                  <Text variant="body-strong" tabular>{effective.number || `化验单 #${effective.id}`}</Text>
                  <StatusBadge
                    label={effective.conclusion === 'accept' ? '接收' : '拒收'}
                    tone={effective.conclusion === 'accept' ? 'success' : 'danger'}
                  />
                </View>
                <Text variant="caption" tone="secondary" tabular>
                  水分：{effective.moisture || '-'}% · 容量：{effective.bulkDensity || '-'} g/L
                </Text>
                {effective.reason ? (
                  <Text variant="caption" tone="secondary">说明：{effective.reason}</Text>
                ) : null}
                {!isFinalLocked && !hasActivePermit && (canEditTrip || canInspect) ? (
                  <View className="flex-row gap-2 pt-1">
                    {canEditTrip ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        disabled={isOffline}
                        onPress={() =>
                          openReason('解绑化验单', '请填写解绑原因', async (reason) => {
                            await cmdMutation.mutateAsync({ action: 'unlink-inspection', payload: { reason } });
                          })
                        }
                      >
                        解绑化验单
                      </Button>
                    ) : null}
                    {canInspect ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        className="flex-1"
                        disabled={isOffline}
                        onPress={() =>
                          openReason('作废化验单', '请填写作废原因', async (reason) => {
                            await voidInspection(effective.id, effective.version, reason);
                            toast.success('化验单已作废');
                            invalidateAll();
                          })
                        }
                      >
                        作废化验单
                      </Button>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : (
              <View className="gap-2.5 rounded-2xl border border-border bg-surface p-4">
                <Text variant="body-sm" tone="secondary">尚未绑定生效化验单</Text>
                {!isFinalLocked && !hasActivePermit && (canInspect || canEditTrip) ? (
                  <View className="gap-2">
                    {canInspect ? (
                      <Button size="sm" variant="primary" disabled={isOffline} onPress={() => setLabOpen(true)}>
                        直接录入化验结果
                      </Button>
                    ) : null}
                    {canEditTrip && (unlinkedQuery.data?.items ?? []).map((u) => (
                      <Pressable
                        key={u.id}
                        disabled={isOffline || cmdMutation.isPending}
                        onPress={() =>
                          cmdMutation.mutate({ action: 'link-inspection', payload: { inspectionId: u.id } })
                        }
                        className="flex-row items-center justify-between rounded-xl border border-info-border bg-info-subtle p-3"
                      >
                        <View className="flex-1">
                          <Text variant="body-sm" className="font-semibold">
                            关联独立化验单 {u.number}
                          </Text>
                          <Text variant="caption" tone="secondary">
                            {u.conclusion === 'accept' ? '接收' : '拒收'} · 水分 {u.moisture}%
                          </Text>
                        </View>
                        <Text variant="caption" tone="brand" className="font-semibold">一键绑定</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            )}
          </View>

          {detail.deductions && detail.deductions.length > 0 ? (
            <View className="gap-2 rounded-2xl border border-border bg-surface p-4">
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="body-strong">扣减提示</Text>
                <Text variant="caption" tone="secondary">{detail.deductions.length} 项</Text>
              </View>
              <DeductionItems items={detail.deductions} />
              <Text variant="caption" tone="tertiary">比例项按最终净重折算；杂质扣减在称重台回磅时录入。</Text>
            </View>
          ) : null}

          {/* 2. 卸粮确认 */}
          <View className="gap-2">
            <SectionHeader title="2. 现场卸粮仓位" />
            <View className="gap-2 rounded-2xl border border-border bg-surface p-4">
              {trip.unloadedAt ? (
                <>
                  <View className="flex-row items-center justify-between">
                    <Text variant="body-strong">{trip.unloadingLocation}</Text>
                    <StatusBadge label="已卸粮" tone="success" />
                  </View>
                  <Text variant="caption" tone="secondary" tabular>
                    确认于 {fmtDateTime(trip.unloadedAt)}
                  </Text>
                </>
              ) : (
                <Text variant="body-sm" tone="secondary">尚未确认卸粮仓位</Text>
              )}
              {!isFinalLocked && !hasActivePermit && canUnload ? (
                <View className="flex-row gap-2 pt-1">
                  <Button
                    size="sm"
                    variant={trip.unloadedAt ? 'outline' : 'primary'}
                    className="flex-1"
                    disabled={isOffline}
                    onPress={() => {
                      setUnloadLocation(trip.unloadingLocation || '');
                      setUnloadOpen(true);
                    }}
                  >
                    {trip.unloadedAt ? '修改粮仓' : '选择粮仓并确认卸粮'}
                  </Button>
                  {trip.unloadedAt ? (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="flex-1"
                      disabled={isOffline}
                      onPress={() =>
                        openReason('撤回卸粮确认', '请填写撤回原因', async (reason) => {
                          await cmdMutation.mutateAsync({ action: 'revoke-unloading', payload: { reason } });
                        })
                      }
                    >
                      撤回卸粮
                    </Button>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>

          {/* 3. 关联磅单 */}
          <View className="gap-2">
            <SectionHeader title="3. 关联正式磅单" />
            {detail.ticket ? (
              <View className="gap-2 rounded-2xl border border-border bg-surface p-4">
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
                {!isFinalLocked && canTicket ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={isOffline}
                    onPress={() =>
                      openReason('解绑磅单', '请填写解绑原因（若已开出门证将自动撤回）', async (reason) => {
                        await cmdMutation.mutateAsync({ action: 'unlink-ticket', payload: { reason } });
                      })
                    }
                  >
                    解绑磅单
                  </Button>
                ) : null}
              </View>
            ) : (
              <View className="gap-2 rounded-2xl border border-border bg-surface p-4">
                <Text variant="body-sm" tone="secondary">尚未关联磅单</Text>
                {!isFinalLocked && !hasActivePermit && canTicket ? (
                  <Button size="sm" variant="primary" disabled={isOffline} onPress={() => setTicketSheetOpen(true)}>
                    选择候选磅单关联
                  </Button>
                ) : null}
              </View>
            )}
          </View>

          {/* 4. 出门证 */}
          <View className="gap-2">
            <SectionHeader title="4. 出门证" />
            {permit && permit.status !== 'revoked' ? (
              <View className="gap-2 rounded-2xl border border-border bg-surface p-4">
                <View className="flex-row items-center justify-between">
                  <Text variant="body-strong" tabular>{permit.number}</Text>
                  <StatusBadge
                    label={permit.status === 'approved' ? '已生效待放行' : '待审批'}
                    tone={permit.status === 'approved' ? 'success' : 'warning'}
                  />
                </View>
                <Text variant="caption" tone="secondary" tabular>
                  开具：{fmtDateTime(permit.createdAt)}
                  {permit.approvedAt ? ` · 生效：${fmtDateTime(permit.approvedAt)}` : ''}
                </Text>
                {!isFinalLocked && (canApprovePermit || canIssue) ? (
                  <View className="flex-row gap-2 pt-1">
                    {canApprovePermit ? (
                      <Button
                        size="sm"
                        variant="primary"
                        className="flex-1"
                        disabled={isOffline}
                        onPress={() => setApproveOpen(true)}
                      >
                        审批通过
                      </Button>
                    ) : null}
                    {canIssue ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        className="flex-1"
                        disabled={isOffline}
                        onPress={() =>
                          openReason('撤回出门证', '请填写撤回原因', async (reason) => {
                            await cmdMutation.mutateAsync({ action: 'revoke-permit', payload: { reason } });
                          })
                        }
                      >
                        撤回出门证
                      </Button>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : inspRejected ? (
              <View className="rounded-2xl border border-danger-border bg-danger-subtle p-4">
                <Text variant="body-sm" tone="danger">本趟已判拒收，无需开具出门证，门卫可直接核验退厂。</Text>
              </View>
            ) : (
              <View className="gap-2.5 rounded-2xl border border-border bg-surface p-4">
                <Text variant="caption" tone="secondary">
                  放行前提：{inspReady ? '✓ 检验接收' : '○ 检验接收'} · {unloadReady ? '✓ 已卸粮' : '○ 已卸粮'} · {ticketReady ? '✓ 有效磅单' : '○ 有效磅单'}
                </Text>
                {canIssuePermit ? (
                  <Button disabled={isOffline} onPress={() => setIssueOpen(true)}>
                    一键开具出门证
                  </Button>
                ) : null}
              </View>
            )}
          </View>

          {/* 5. 流转日志 */}
          <View className="gap-2">
            <SectionHeader title="5. 流转日志" />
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
                          <Text variant="body-sm" className="flex-1 font-medium">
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
        </View>
      )}

      {/* 卸粮仓库选择弹窗 */}
      <BottomSheetModal visible={unloadOpen} title="选择实际卸粮仓位" onClose={() => setUnloadOpen(false)}>
        <View className="gap-3 pb-4">
          {granariesQuery.isLoading ? (
            <LoadingState message="加载仓库列表中..." />
          ) : granariesQuery.isError ? (
            <ErrorState
              title="仓库列表加载失败"
              message={
                granariesQuery.error instanceof Error
                  ? granariesQuery.error.message
                  : '请检查网络后重试'
              }
              onRetry={() => void granariesQuery.refetch()}
            />
          ) : (granariesQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="暂无可用粮仓"
              description="请联系管理员在仓库维护中新增或启用粮仓。"
            />
          ) : (
            <View className="overflow-hidden rounded-xl border border-border bg-surface">
              {(granariesQuery.data ?? []).map((g, idx) => {
                const selected = unloadLocation === g.name;
                return (
                  <React.Fragment key={g.id}>
                    {idx > 0 ? <Separator /> : null}
                    <Pressable
                      onPress={() => setUnloadLocation(g.name)}
                      className={cn(
                        'flex-row items-center justify-between p-3.5',
                        selected ? 'bg-brand-subtle' : 'active:bg-surface-secondary',
                      )}
                    >
                      <Text variant="body-sm" className={selected ? 'font-semibold' : ''}>
                        {g.name}
                      </Text>
                      {selected ? <Check size={16} color={colors.brandForeground} /> : null}
                    </Pressable>
                  </React.Fragment>
                );
              })}
            </View>
          )}
          <Button
            loading={cmdMutation.isPending}
            disabled={!unloadLocation.trim()}
            onPress={() =>
              cmdMutation
                .mutateAsync({ action: 'confirm-unloading', payload: { location: unloadLocation.trim() } })
                .then(() => setUnloadOpen(false))
            }
          >
            确认卸粮仓位
          </Button>
        </View>
      </BottomSheetModal>

      {/* 候选磅单关联弹窗 */}
      <BottomSheetModal
        visible={ticketSheetOpen}
        title={pendingCandidate ? '确认信息差异' : '关联正式磅单'}
        onClose={() => {
          setPendingCandidate(null);
          setTicketSheetOpen(false);
        }}
      >
        {pendingCandidate ? (
          <View className="gap-3 pb-4">
            <View className="gap-1 rounded-xl border border-border bg-surface p-3.5">
              <Text variant="body-strong" tabular>
                {pendingCandidate.candidate.ticketNo}
              </Text>
              <Text variant="caption" tone="secondary" tabular>
                出单 {formatCandidateTimestamp(pendingCandidate.candidate.issuedAt)} · 净重{' '}
                {pendingCandidate.candidate.finalNet} 吨
              </Text>
            </View>
            <View className="gap-1.5 rounded-xl border border-warning-border bg-warning-subtle p-3.5">
              <Text variant="caption" tone="warning" className="font-semibold">
                流转单与磅单存在以下差异
              </Text>
              {pendingCandidate.diffs.map((diff, idx) => (
                <Text key={idx} variant="body-sm" tone="warning">
                  • {diff}
                </Text>
              ))}
            </View>
            <View className="gap-2 pt-1">
              <Button
                loading={cmdMutation.isPending}
                onPress={() => {
                  cmdMutation
                    .mutateAsync({
                      action: 'link-ticket',
                      payload: {
                        ticketSiteCode: pendingCandidate.candidate.siteCode,
                        ticketNo: pendingCandidate.candidate.ticketNo,
                        syncFromTicket: true,
                      },
                    })
                    .then(() => {
                      setPendingCandidate(null);
                      setTicketSheetOpen(false);
                    })
                    .catch(() => {
                      void candidatesQuery.refetch();
                      void query.refetch();
                    });
                }}
              >
                同步并关联
              </Button>
              <Button
                variant="secondary"
                loading={cmdMutation.isPending}
                onPress={() => {
                  cmdMutation
                    .mutateAsync({
                      action: 'link-ticket',
                      payload: {
                        ticketSiteCode: pendingCandidate.candidate.siteCode,
                        ticketNo: pendingCandidate.candidate.ticketNo,
                        syncFromTicket: false,
                      },
                    })
                    .then(() => {
                      setPendingCandidate(null);
                      setTicketSheetOpen(false);
                    })
                    .catch(() => {
                      void candidatesQuery.refetch();
                      void query.refetch();
                    });
                }}
              >
                仅关联不覆盖
              </Button>
              <Button
                variant="outline"
                disabled={cmdMutation.isPending}
                onPress={() => setPendingCandidate(null)}
              >
                返回重选
              </Button>
            </View>
          </View>
        ) : (
          <View className="gap-3 pb-4">
            <Pressable
              onPress={() => setSyncFromTicket((v) => !v)}
              className="flex-row items-center gap-2 rounded-xl border border-border bg-surface-secondary p-3"
            >
              <View
                className={`h-4 w-4 items-center justify-center rounded border ${
                  syncFromTicket ? 'border-brand bg-brand' : 'border-border bg-surface'
                }`}
              >
                {syncFromTicket ? <Check size={12} color={colors.brandForeground} /> : null}
              </View>
              <Text variant="caption" className="flex-1">
                若粮种/供应商与磅单有差异，自动以磅单为准同步流转单信息
              </Text>
            </Pressable>
            {candidatesQuery.isLoading ? (
              <LoadingState message="正在查询候选磅单..." />
            ) : candidatesQuery.isError ? (
              <ErrorState
                title="候选磅单加载失败"
                message={
                  candidatesQuery.error instanceof Error
                    ? candidatesQuery.error.message
                    : '请确认网络后重试'
                }
                onRetry={() => void candidatesQuery.refetch()}
              />
            ) : (candidatesQuery.data ?? []).length === 0 ? (
              <EmptyState title="暂无可关联磅单" description="未查询到同厂区同车牌的未占用入库磅单。" />
            ) : (
              <View className="gap-2">
                {(candidatesQuery.data ?? []).map((c: TicketCandidate) => {
                  const issuedLabel = formatCandidateTimestamp(c.issuedAt);
                  const secondLabel = formatCandidateTimestamp(c.secondConfirmedAt);
                  return (
                    <Pressable
                      key={`${c.siteCode}-${c.ticketNo}`}
                      disabled={cmdMutation.isPending}
                      onPress={() => {
                        const diffs = getCandidateDifferences(
                          c,
                          trip?.materialCode,
                          trip?.materialName,
                          trip?.partyCode,
                          trip?.partyName,
                        );
                        if (diffs.length > 0) {
                          setPendingCandidate({ candidate: c, diffs });
                          return;
                        }
                        cmdMutation
                          .mutateAsync({
                            action: 'link-ticket',
                            payload: {
                              ticketSiteCode: c.siteCode,
                              ticketNo: c.ticketNo,
                              syncFromTicket,
                            },
                          })
                          .then(() => setTicketSheetOpen(false))
                          .catch(() => {
                            void candidatesQuery.refetch();
                            void query.refetch();
                          });
                      }}
                      className="gap-1 rounded-xl border border-border bg-surface p-3.5 active:bg-surface-secondary"
                    >
                      <View className="flex-row items-center justify-between">
                        <Text variant="body-strong" tabular>{c.ticketNo}</Text>
                        <Text variant="caption" tone="brand" className="font-semibold">点击关联</Text>
                      </View>
                      <Text variant="caption" tone="secondary" tabular>
                        {c.materialName} · {c.partyName || '无供应商'} · 净重 {c.finalNet} 吨
                      </Text>
                      <Text variant="caption" tone="tertiary" tabular>
                        出单 {issuedLabel}
                        {secondLabel !== '—' ? ` · 回磅 ${secondLabel}` : ''}
                      </Text>
                      {(c.differences?.length || c.timeWarning) ? (
                        <Text variant="caption" tone="warning">
                          {[...(c.differences ?? []), c.timeWarning].filter(Boolean).join('；')}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        )}
      </BottomSheetModal>

      {/* 目测录入/更正弹窗 */}
      <BottomSheetModal visible={visualOpen} title="目测检验记录" onClose={() => setVisualOpen(false)}>
        <View className="gap-3 pb-4">
          <View className="flex-row gap-2">
            <Button
              size="sm"
              className="flex-1"
              variant={visualConclusion === 'accept' ? 'primary' : 'outline'}
              onPress={() => setVisualConclusion('accept')}
            >
              接收
            </Button>
            <Button
              size="sm"
              className="flex-1"
              variant={visualConclusion === 'reject' ? 'destructive' : 'outline'}
              onPress={() => setVisualConclusion('reject')}
            >
              拒收
            </Button>
          </View>
          <Input
            label={trip?.visualConclusion ? '更正原因 *' : visualConclusion === 'reject' ? '拒收原因 *' : '说明（选填）'}
            placeholder="请输入说明或原因"
            value={visualReason}
            onChangeText={setVisualReason}
          />
          <Button
            loading={cmdMutation.isPending}
            disabled={(visualConclusion === 'reject' && !visualReason.trim()) || (Boolean(trip?.visualConclusion) && !visualReason.trim())}
            onPress={() =>
              cmdMutation
                .mutateAsync({
                  action: 'record-visual',
                  payload: { conclusion: visualConclusion, reason: visualReason.trim() },
                })
                .then(() => setVisualOpen(false))
            }
          >
            确认提交
          </Button>
        </View>
      </BottomSheetModal>

      {/* 直接录入化验单弹窗 */}
      <BottomSheetModal visible={labOpen} title="录入化验结果" onClose={() => setLabOpen(false)}>
        <View className="gap-3 pb-4">
          <Input
            label="水分（%）*"
            keyboardType="decimal-pad"
            placeholder="例如 14.50"
            value={labMoisture}
            error={labMetrics.moistureError}
            onChangeText={(t) => setLabMoisture(sanitizeDecimalInput(t))}
          />
          <DeductionPreview
            materialCode={trip?.materialCode ?? ''}
            moisture={labMoisture}
            enabled={labConclusion === 'accept'}
          />
          <Input
            label="容量（g/L）*"
            keyboardType="decimal-pad"
            placeholder="例如 750"
            value={labBulkDensity}
            error={labMetrics.bulkDensityError}
            onChangeText={(t) => setLabBulkDensity(sanitizeDecimalInput(t))}
          />
          <View className="flex-row gap-2">
            <Button
              size="sm"
              className="flex-1"
              variant={labConclusion === 'accept' ? 'primary' : 'outline'}
              onPress={() => setLabConclusion('accept')}
            >
              接收
            </Button>
            <Button
              size="sm"
              className="flex-1"
              variant={labConclusion === 'reject' ? 'destructive' : 'outline'}
              onPress={() => setLabConclusion('reject')}
            >
              拒收
            </Button>
          </View>
          {labConclusion === 'reject' ? (
            <Input label="拒收原因 *" placeholder="请输入拒收原因" value={labReason} onChangeText={setLabReason} />
          ) : null}
          <Button
            loading={labCreateMutation.isPending}
            disabled={!labMetrics.valid || (labConclusion === 'reject' && !labReason.trim())}
            onPress={() => labCreateMutation.mutate()}
          >
            保存并生效
          </Button>
        </View>
      </BottomSheetModal>

      {/* 通用原因弹窗（撤回/解绑/作废） */}
      <BottomSheetModal
        visible={reasonSheet !== null}
        title={reasonSheet?.title ?? ''}
        onClose={() => setReasonSheet(null)}
      >
        <View className="gap-3 pb-4">
          <Input
            placeholder={reasonSheet?.placeholder}
            value={reasonInput}
            onChangeText={setReasonInput}
          />
          <Button
            variant="destructive"
            disabled={!reasonInput.trim()}
            loading={cmdMutation.isPending}
            onPress={async () => {
              if (!reasonSheet || !reasonInput.trim()) return;
              try {
                await reasonSheet.onConfirm(reasonInput.trim());
                setReasonSheet(null);
              } catch (err) {
                toast.error('操作失败', err instanceof Error ? err.message : '请稍后重试');
              }
            }}
          >
            确认提交
          </Button>
        </View>
      </BottomSheetModal>

      <ConfirmDialog
        visible={issueOpen}
        title="一键开具出门证"
        description="确认根据当前检验、卸粮与有效磅单开具并直接生效出门证吗？"
        confirmLabel="一键开证"
        loading={cmdMutation.isPending}
        onCancel={() => setIssueOpen(false)}
        onConfirm={() =>
          cmdMutation
            .mutateAsync({ action: 'issue-permit', payload: { autoApprove: true } })
            .then(() => setIssueOpen(false))
        }
      />

      <ConfirmDialog
        visible={approveOpen}
        title="审批出门证"
        description="审批通过后门卫即可核验车辆出厂放行。"
        confirmLabel="审批通过"
        loading={cmdMutation.isPending}
        onCancel={() => setApproveOpen(false)}
        onConfirm={() =>
          cmdMutation
            .mutateAsync({ action: 'approve-permit', payload: { permitId: detail?.permit?.id } })
            .then(() => setApproveOpen(false))
        }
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
