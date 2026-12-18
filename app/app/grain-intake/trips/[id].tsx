import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  Eye,
  FileText,
  FlaskConical,
  History,
  Link2Off,
  Pencil,
  RotateCcw,
  Scale,
  ShieldCheck,
  Trash2,
  Unlink,
  Warehouse,
} from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Input, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DetailHero,
  FloatingActionDock,
  FormChoiceRow,
  FormSwitchRow,
  KeyValueGroup,
  PageHeader,
  ScreenScaffold,
  SectionCard,
  StatusBadge,
  StepDots,
  Timeline,
  type DetailHeroMetric,
  type DockAction,
  type FormChoiceOption,
  type OverflowAction,
  type StepDotItem,
  type TimelineEntry,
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
import { buildGrainTripSteps, getGrainTripAlertBadge } from '@/features/grain-intake/display';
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

const CONCLUSION_OPTIONS: readonly FormChoiceOption<'accept' | 'reject'>[] = [
  { value: 'accept', label: '接收', tone: 'success' },
  { value: 'reject', label: '拒收', tone: 'danger' },
];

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

  const canEditTrip = canAccessModule(user, permissions, {
    requiredPermissions: ['grain-intake:trip-edit'],
  });
  const canVisual = canAccessModule(user, permissions, {
    requiredPermissions: ['grain-intake:visual'],
  });
  const canInspect = canAccessModule(user, permissions, {
    requiredPermissions: ['laboratory:inspect'],
  });
  const canUnload = canAccessModule(user, permissions, {
    requiredPermissions: ['grain-intake:unload'],
  });
  const canTicket = canAccessModule(user, permissions, {
    requiredPermissions: ['grain-intake:ticket'],
  });
  const canIssue = canAccessModule(user, permissions, {
    requiredPermissions: ['grain-intake:issue-permit'],
  });
  const canApprove = canAccessModule(user, permissions, {
    requiredPermissions: ['grain-intake:approve-permit'],
  });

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
  const [reasonSubmitting, setReasonSubmitting] = useState(false);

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
    enabled: Boolean(
      trip &&
        trip.inspectionMethod === 'lab' &&
        !trip.effectiveInspectionId &&
        !isFinalLocked &&
        !hasActivePermit,
    ),
  });

  const invalidateAll = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['app-grain-trip-detail', tripId] });
    void qc.invalidateQueries({ queryKey: ['app-grain-trips'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-permits'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-rejections'] });
  }, [qc, tripId]);

  const cmdMutation = useMutation({
    mutationFn: ({
      action,
      payload,
    }: {
      action: GrainTripActionName;
      payload: Omit<GrainCommandPayload, 'version'>;
    }) => runGrainTripAction(tripId, action, { version: query.data!.trip.version, ...payload }),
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

  const effective = detail?.inspections.find(
    (i) => i.id === trip?.effectiveInspectionId && i.status === 'confirmed',
  );
  const visual = trip?.inspectionMethod === 'visual';
  const inspReady = visual
    ? trip?.visualConclusion === 'accept'
    : effective?.conclusion === 'accept';
  const inspRejected = visual
    ? trip?.visualConclusion === 'reject'
    : effective?.conclusion === 'reject';
  const unloadReady = Boolean(trip?.unloadedAt && trip?.unloadingLocation);
  const ticketReady = Boolean(trip?.ticketId && detail?.ticket && detail.ticket.status === 'valid');

  const canIssuePermit = Boolean(
    canIssue && trip && !isFinalLocked && !hasActivePermit && inspReady && unloadReady && ticketReady,
  );
  const canApprovePermit = Boolean(
    canApprove && trip && permit && permit.status === 'pending' && !isFinalLocked,
  );

  const openReason = useCallback(
    (title: string, placeholder: string, onConfirm: (reason: string) => Promise<void>) => {
      setReasonInput('');
      setReasonSheet({ title, placeholder, onConfirm });
    },
    [],
  );

  const openVisualSheet = useCallback(() => {
    if (!trip) return;
    setVisualConclusion(trip.visualConclusion === 'reject' ? 'reject' : 'accept');
    setVisualReason(trip.visualReason || '');
    setVisualOpen(true);
  }, [trip]);

  const openUnloadSheet = useCallback(() => {
    if (!trip) return;
    setUnloadLocation(trip.unloadingLocation || '');
    setUnloadOpen(true);
  }, [trip]);

  const labMetrics = validateLabMetrics(labMoisture, labBulkDensity);
  const warnings = trip?.warnings?.length
    ? trip.warnings
    : detail?.ticketWarning
      ? [detail.ticketWarning]
      : [];

  type PendingWorkflowAction = {
    key: string;
    label: string;
    dockLabel: string;
    icon: DockAction['icon'];
    overflowIcon: OverflowAction['icon'];
    onPress: () => void;
  };

  const nextActions = useMemo<PendingWorkflowAction[]>(() => {
    if (!trip || !detail || isFinalLocked) return [];
    const list: PendingWorkflowAction[] = [];

    if (canApprovePermit) {
      list.push({
        key: 'approve-permit',
        label: '审批通过出门证',
        dockLabel: '审批通过',
        icon: 'check',
        overflowIcon: ShieldCheck,
        onPress: () => setApproveOpen(true),
      });
    }
    if (canIssuePermit) {
      list.push({
        key: 'issue-permit',
        label: '一键开具出门证',
        dockLabel: '一键开具出门证',
        icon: 'arrow',
        overflowIcon: ShieldCheck,
        onPress: () => setIssueOpen(true),
      });
    }
    if (!hasActivePermit && visual && !trip.visualConclusion && canVisual) {
      list.push({
        key: 'record-visual',
        label: '记录目测结论',
        dockLabel: '记录目测结论',
        icon: 'arrow',
        overflowIcon: Eye,
        onPress: openVisualSheet,
      });
    }
    if (!hasActivePermit && !visual && !effective && canInspect) {
      list.push({
        key: 'create-lab',
        label: '录入化验结果',
        dockLabel: '录入化验结果',
        icon: 'arrow',
        overflowIcon: FlaskConical,
        onPress: () => setLabOpen(true),
      });
    }
    if (!hasActivePermit && !trip.unloadedAt && canUnload) {
      list.push({
        key: 'confirm-unload',
        label: '确认卸粮仓位',
        dockLabel: '确认卸粮',
        icon: 'arrow',
        overflowIcon: Warehouse,
        onPress: openUnloadSheet,
      });
    }
    if (!hasActivePermit && !detail.ticket && canTicket) {
      list.push({
        key: 'link-ticket',
        label: '关联正式磅单',
        dockLabel: '关联磅单',
        icon: 'arrow',
        overflowIcon: Scale,
        onPress: () => setTicketSheetOpen(true),
      });
    }

    return list;
  }, [
    trip,
    detail,
    isFinalLocked,
    canApprovePermit,
    canIssuePermit,
    hasActivePermit,
    visual,
    canVisual,
    openVisualSheet,
    effective,
    canInspect,
    canUnload,
    openUnloadSheet,
    canTicket,
  ]);

  const dockFooter = useMemo(() => {
    if (!trip || nextActions.length === 0) return undefined;
    const primaryAction = nextActions[0]!;
    const secondaryAction = nextActions[1];

    return (
      <FloatingActionDock
        secondary={
          secondaryAction
            ? {
                label: secondaryAction.dockLabel,
                disabled: isOffline || cmdMutation.isPending,
                onPress: secondaryAction.onPress,
              }
            : undefined
        }
        primary={{
          label: primaryAction.dockLabel,
          icon: primaryAction.icon,
          disabled: isOffline || cmdMutation.isPending,
          onPress: primaryAction.onPress,
        }}
      />
    );
  }, [trip, nextActions, isOffline, cmdMutation.isPending]);

  const overflowActions = useMemo<OverflowAction[]>(() => {
    if (!trip || !detail || isFinalLocked) return [];
    const list: OverflowAction[] = [];

    for (const extra of nextActions.slice(2)) {
      list.push({
        key: extra.key,
        label: extra.label,
        icon: extra.overflowIcon,
        disabled: isOffline,
        onPress: extra.onPress,
      });
    }

    if (!hasActivePermit && canEditTrip) {
      list.push({
        key: 'edit-trip',
        label: '更正登记信息',
        icon: Pencil,
        disabled: isOffline,
        onPress: () => router.push(`/grain-intake/register?tripId=${trip.id}` as Href),
      });
    }

    if (!hasActivePermit && visual && Boolean(trip.visualConclusion) && canVisual) {
      list.push({
        key: 'edit-visual',
        label: '更正目测结论',
        icon: Eye,
        disabled: isOffline,
        onPress: openVisualSheet,
      });
    }

    if (!hasActivePermit && Boolean(trip.unloadedAt) && canUnload) {
      list.push({
        key: 'edit-unload',
        label: '修改卸粮仓位',
        icon: Warehouse,
        disabled: isOffline,
        onPress: openUnloadSheet,
      });
    }

    if (!hasActivePermit && !visual && effective && canEditTrip) {
      list.push({
        key: 'unlink-inspection',
        label: '解绑化验单',
        icon: Unlink,
        disabled: isOffline,
        onPress: () =>
          openReason('解绑化验单', '请填写解绑原因', async (reason) => {
            await cmdMutation.mutateAsync({ action: 'unlink-inspection', payload: { reason } });
          }),
      });
    }

    if (!hasActivePermit && !visual && effective && canInspect) {
      list.push({
        key: 'void-inspection',
        label: '作废化验单',
        icon: Trash2,
        destructive: true,
        disabled: isOffline,
        onPress: () =>
          openReason('作废化验单', '请填写作废原因', async (reason) => {
            await voidInspection(effective.id, effective.version, reason);
            toast.success('化验单已作废');
            invalidateAll();
          }),
      });
    }

    if (!hasActivePermit && Boolean(trip.unloadedAt) && canUnload) {
      list.push({
        key: 'revoke-unloading',
        label: '撤回卸粮确认',
        icon: RotateCcw,
        destructive: true,
        disabled: isOffline,
        onPress: () =>
          openReason('撤回卸粮确认', '请填写撤回原因', async (reason) => {
            await cmdMutation.mutateAsync({ action: 'revoke-unloading', payload: { reason } });
          }),
      });
    }

    if (detail.ticket && canTicket) {
      list.push({
        key: 'unlink-ticket',
        label: '解绑磅单',
        icon: Link2Off,
        destructive: true,
        disabled: isOffline,
        onPress: () =>
          openReason(
            '解绑磅单',
            '请填写解绑原因（若已开出门证将自动撤回）',
            async (reason) => {
              await cmdMutation.mutateAsync({ action: 'unlink-ticket', payload: { reason } });
            },
          ),
      });
    }

    if (hasActivePermit && canIssue) {
      list.push({
        key: 'revoke-permit',
        label: '撤回出门证',
        icon: RotateCcw,
        destructive: true,
        disabled: isOffline,
        onPress: () =>
          openReason('撤回出门证', '请填写撤回原因', async (reason) => {
            await cmdMutation.mutateAsync({ action: 'revoke-permit', payload: { reason } });
          }),
      });
    }

    if (canEditTrip) {
      list.push({
        key: 'cancel-trip',
        label: '作废流转单',
        icon: Trash2,
        destructive: true,
        disabled: isOffline,
        onPress: () =>
          openReason('作废流转单', '请输入作废原因', async (reason) => {
            await cmdMutation.mutateAsync({ action: 'cancel', payload: { reason } });
          }),
      });
    }

    return list;
  }, [
    trip,
    detail,
    isFinalLocked,
    nextActions,
    hasActivePermit,
    canEditTrip,
    isOffline,
    router,
    visual,
    canVisual,
    openVisualSheet,
    canUnload,
    openUnloadSheet,
    effective,
    openReason,
    cmdMutation,
    canInspect,
    invalidateAll,
    canTicket,
    canIssue,
  ]);

  const timelineEntries = useMemo<TimelineEntry[]>(() => {
    return (detail?.events ?? []).map((ev) => {
      const lowerAction = (ev.action || '').toLowerCase();
      const isDanger =
        lowerAction.includes('cancel') ||
        lowerAction.includes('void') ||
        lowerAction.includes('revoke') ||
        lowerAction.includes('unlink') ||
        lowerAction.includes('reject');
      return {
        id: ev.id,
        title: ev.description,
        actor: ev.actorName ? `经办：${ev.actorName}` : undefined,
        time: fmtDateTime(ev.createdAt),
        state: isDanger ? 'danger' : 'done',
      };
    });
  }, [detail?.events]);

  const showHero = Boolean(trip && detail && !query.isLoading && !query.isError);
  const mainStageKey = trip
    ? trip.mainStage || trip.stage || (trip.exitedAt ? 'exited' : '')
    : '';
  const alertBadge = trip ? getGrainTripAlertBadge(trip) : undefined;
  const ticketNet = detail?.ticket ? calcFinalNet(detail.ticket.ticket) : '';

  const heroMetrics = useMemo<DetailHeroMetric[]>(() => {
    if (!trip || !detail) return [];
    return [
      {
        label: visual ? '目测' : '化验',
        value: visual
          ? trip.visualConclusion === 'accept'
            ? '接收'
            : trip.visualConclusion === 'reject'
              ? '拒收'
              : '待目测'
          : effective
            ? effective.conclusion === 'accept'
              ? `${effective.moisture || '-'}%`
              : '拒收'
            : '待化验',
        tone: inspRejected ? 'danger' : 'default',
      },
      {
        label: '卸粮仓位',
        value: trip.unloadingLocation || '待卸粮',
      },
      {
        label: '磅单净重',
        value: detail.ticket
          ? detail.ticket.status === 'void'
            ? '已作废'
            : `${ticketNet} 吨`
          : '待关联',
        tone: detail.ticket?.status === 'void' ? 'danger' : 'default',
      },
      {
        label: '出门证',
        value:
          permit && permit.status !== 'revoked'
            ? permit.status === 'approved'
              ? '已生效'
              : '待审批'
            : inspRejected
              ? '拒收免证'
              : trip.exitedAt
                ? '已出厂'
                : '未开具',
        tone: inspRejected ? 'danger' : 'default',
      },
    ];
  }, [trip, detail, visual, effective, inspRejected, ticketNet, permit]);

  const permitPrereqSteps = useMemo<StepDotItem[]>(
    () => [
      { label: inspReady ? '检验接收' : '待检验接收', state: inspReady ? 'done' : 'pending' },
      { label: unloadReady ? '已卸粮' : '待卸粮', state: unloadReady ? 'done' : 'pending' },
      { label: ticketReady ? '有效磅单' : '待有效磅单', state: ticketReady ? 'done' : 'pending' },
    ],
    [inspReady, unloadReady, ticketReady],
  );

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
          title="流转单详情"
          onBack={() => safeBack(router, '/grain-intake/flow')}
          actions={overflowActions}
        />
      }
      footer={dockFooter}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {query.isLoading ? (
        <LoadingState message="正在加载流转单详情..." />
      ) : query.isError || !detail || !trip ? (
        <ErrorState
          title="加载失败"
          message={query.error instanceof Error ? query.error.message : '流转单不存在或无权查看'}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <DetailHero
            eyebrow={`${trip.number} · ${trip.siteCode} · ${visual ? '目测' : '化验'}`}
            title={trip.plate}
            primaryLabel={detail.ticket ? '净重' : effective?.moisture ? '化验水分' : undefined}
            primaryValue={
              detail.ticket
                ? `${ticketNet} 吨`
                : effective?.moisture
                  ? `${effective.moisture}%`
                  : undefined
            }
            statusSlot={
              <>
                <StatusBadge
                  variant="frosted"
                  label={formatGrainStageLabel(mainStageKey, trip.inspectionMethod)}
                  tone={getGrainStageTone(mainStageKey, trip.exitedAt)}
                />
                {alertBadge ? (
                  <StatusBadge
                    variant="frosted"
                    label={alertBadge.label}
                    tone={alertBadge.tone}
                  />
                ) : null}
              </>
            }
            alertText={
              trip.cancelledAt
                ? `流转单已作废${trip.cancelReason ? `：${trip.cancelReason}` : ''}`
                : warnings.length > 0
                  ? `异常提醒：${warnings.join('；')}`
                  : undefined
            }
            metrics={heroMetrics}
          />

          <View className="-mt-4 gap-3">
            {/* 单据概况 */}
            <SectionCard title="单据概况" icon={FileText}>
              <View className="gap-3">
                <StepDots items={buildGrainTripSteps(trip)} />
                <Separator />
                <KeyValueGroup
                  divided
                  items={[
                    { label: '送货物料', value: trip.materialName || trip.materialCode },
                    { label: '供应商', value: trip.partyName || '未核实供应商' },
                    { label: '检验方式', value: visual ? '现场目测' : '化验检验' },
                    {
                      label: '卸粮仓位',
                      value: trip.unloadingLocation,
                      hideIfEmpty: true,
                    },
                    {
                      label: '司机 / 电话',
                      value: `${trip.driver || ''} ${trip.driverPhone || ''}`.trim(),
                      tabular: true,
                      hideIfEmpty: true,
                    },
                    {
                      label: '关联合同',
                      value: trip.contractNo,
                      tabular: true,
                      hideIfEmpty: true,
                    },
                    { label: '备注', value: trip.remark, hideIfEmpty: true },
                    { label: '登记时间', value: fmtDateTime(trip.createdAt), tabular: true },
                    {
                      label: '出厂时间',
                      value: trip.exitedAt ? fmtDateTime(trip.exitedAt) : '',
                      tabular: true,
                      hideIfEmpty: true,
                    },
                  ]}
                />
              </View>
            </SectionCard>

            {/* 1. 检验记录 */}
            <SectionCard
              title={visual ? '现场目测' : '化验检验'}
              icon={visual ? Eye : FlaskConical}
              action={
                visual ? (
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
                ) : effective ? (
                  <StatusBadge
                    label={effective.conclusion === 'accept' ? '接收' : '拒收'}
                    tone={effective.conclusion === 'accept' ? 'success' : 'danger'}
                  />
                ) : (
                  <StatusBadge label="待化验" tone="warning" />
                )
              }
            >
              {visual ? (
                <KeyValueGroup
                  divided
                  items={[
                    {
                      label: '目测结论',
                      value:
                        trip.visualConclusion === 'accept'
                          ? '接收'
                          : trip.visualConclusion === 'reject'
                            ? '拒收'
                            : '待记录',
                      tone:
                        trip.visualConclusion === 'accept'
                          ? 'success'
                          : trip.visualConclusion === 'reject'
                            ? 'danger'
                            : 'secondary',
                    },
                    {
                      label: '说明',
                      value: trip.visualReason,
                      hideIfEmpty: true,
                    },
                  ]}
                />
              ) : effective ? (
                <KeyValueGroup
                  divided
                  items={[
                    {
                      label: '化验单号',
                      value: effective.number || `化验单 #${effective.id}`,
                      tabular: true,
                    },
                    {
                      label: '水分',
                      value: `${effective.moisture || '-'}%`,
                      tabular: true,
                    },
                    {
                      label: '容量',
                      value: `${effective.bulkDensity || '-'} g/L`,
                      tabular: true,
                    },
                    {
                      label: '检验说明',
                      value: effective.reason,
                      hideIfEmpty: true,
                    },
                    {
                      label: '备注',
                      value: effective.remark,
                      hideIfEmpty: true,
                    },
                  ]}
                />
              ) : (
                <View className="gap-2.5">
                  <Text variant="body-sm" tone="secondary">
                    尚未绑定生效化验单
                  </Text>
                  {!isFinalLocked &&
                    !hasActivePermit &&
                    canEditTrip &&
                    (unlinkedQuery.data?.items ?? []).map((u) => (
                      <Pressable
                        key={u.id}
                        disabled={isOffline || cmdMutation.isPending}
                        onPress={() =>
                          cmdMutation.mutate({
                            action: 'link-inspection',
                            payload: { inspectionId: u.id },
                          })
                        }
                        className="flex-row items-center justify-between rounded-xl bg-info-subtle px-3.5 py-3 active:opacity-80"
                      >
                        <View className="flex-1 gap-0.5">
                          <Text variant="body-sm" tone="info" className="font-semibold" tabular>
                            独立化验单 {u.number}
                          </Text>
                          <Text variant="caption" tone="secondary" tabular>
                            {u.conclusion === 'accept' ? '接收' : '拒收'} · 水分 {u.moisture}%
                          </Text>
                        </View>
                        <Text variant="caption" tone="brand" className="font-semibold">
                          一键绑定
                        </Text>
                      </Pressable>
                    ))}
                </View>
              )}
            </SectionCard>

            {/* 扣减提示 */}
            {detail.deductions && detail.deductions.length > 0 ? (
              <SectionCard
                title="水分扣减"
                icon={Scale}
                meta={`${detail.deductions.length} 项`}
              >
                <View className="gap-2">
                  <DeductionItems items={detail.deductions} />
                  <Text variant="caption" tone="tertiary">
                    比例项按最终净重折算；杂质扣减在称重台回磅时录入。
                  </Text>
                </View>
              </SectionCard>
            ) : null}

            {/* 2. 现场卸粮仓位 */}
            <SectionCard
              title="现场卸粮"
              icon={Warehouse}
              action={
                <StatusBadge
                  label={trip.unloadedAt ? '已卸粮' : '待卸粮'}
                  tone={trip.unloadedAt ? 'success' : 'warning'}
                />
              }
            >
              {trip.unloadedAt ? (
                <KeyValueGroup
                  divided
                  items={[
                    { label: '卸粮仓位', value: trip.unloadingLocation },
                    { label: '确认时间', value: fmtDateTime(trip.unloadedAt), tabular: true },
                  ]}
                />
              ) : (
                <Text variant="body-sm" tone="secondary">
                  尚未确认卸粮仓位
                </Text>
              )}
            </SectionCard>

            {/* 3. 关联正式磅单 */}
            <SectionCard
              title="关联磅单"
              icon={Scale}
              action={
                detail.ticket ? (
                  <StatusBadge
                    label={detail.ticket.status === 'void' ? '已作废' : '有效磅单'}
                    tone={detail.ticket.status === 'void' ? 'danger' : 'success'}
                  />
                ) : (
                  <StatusBadge label="待关联" tone="warning" />
                )
              }
            >
              {detail.ticket ? (
                <KeyValueGroup
                  divided
                  items={[
                    { label: '磅单号', value: detail.ticket.ticket.ticketNo, tabular: true },
                    {
                      label: '毛重 / 皮重',
                      value: `${detail.ticket.ticket.finalGross} 吨 / ${detail.ticket.ticket.finalTare} 吨`,
                      tabular: true,
                    },
                    {
                      label: '扣重',
                      value: `${detail.ticket.ticket.netAdjustment || '0.00'} 吨`,
                      tabular: true,
                    },
                    {
                      label: '最终净重',
                      value: `${ticketNet} 吨`,
                      tabular: true,
                      tone: 'brand',
                    },
                  ]}
                />
              ) : (
                <Text variant="body-sm" tone="secondary">
                  尚未关联正式磅单
                </Text>
              )}
            </SectionCard>

            {/* 4. 出门证 */}
            <SectionCard
              title="出门证"
              icon={ShieldCheck}
              action={
                permit && permit.status !== 'revoked' ? (
                  <StatusBadge
                    label={permit.status === 'approved' ? '已生效待放行' : '待审批'}
                    tone={permit.status === 'approved' ? 'success' : 'warning'}
                  />
                ) : inspRejected ? (
                  <StatusBadge label="拒收退厂" tone="danger" />
                ) : (
                  <StatusBadge label="未开具" tone="neutral" />
                )
              }
            >
              {permit && permit.status !== 'revoked' ? (
                <KeyValueGroup
                  divided
                  items={[
                    { label: '出门证号', value: permit.number, tabular: true },
                    { label: '开具时间', value: fmtDateTime(permit.createdAt), tabular: true },
                    {
                      label: '生效时间',
                      value: permit.approvedAt ? fmtDateTime(permit.approvedAt) : '',
                      tabular: true,
                      hideIfEmpty: true,
                    },
                  ]}
                />
              ) : inspRejected ? (
                <View className="flex-row items-start gap-2.5 rounded-xl bg-danger-subtle px-3.5 py-3">
                  <AlertTriangle size={18} color={colors.dangerForeground} />
                  <Text variant="body-sm" tone="danger" className="flex-1">
                    本趟已判拒收，无需开具出门证，门卫可直接核验退厂。
                  </Text>
                </View>
              ) : (
                <View className="gap-2">
                  <StepDots items={permitPrereqSteps} />
                </View>
              )}
            </SectionCard>

            {/* 5. 流转日志 */}
            <SectionCard title="流转日志" icon={History}>
              <Timeline entries={timelineEntries} emptyText="暂无流转日志" />
            </SectionCard>
          </View>
        </>
      )}

      {/* 卸粮仓库选择弹窗 */}
      <BottomSheetModal
        visible={unloadOpen}
        title="选择实际卸粮仓位"
        onClose={() => setUnloadOpen(false)}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={cmdMutation.isPending}
              onPress={() => setUnloadOpen(false)}
            />
            <Button
              label="确认卸粮仓位"
              variant="primary"
              size="sm"
              className="flex-[1.5] rounded-full"
              loading={cmdMutation.isPending}
              disabled={!unloadLocation.trim() || cmdMutation.isPending}
              onPress={() =>
                cmdMutation
                  .mutateAsync({
                    action: 'confirm-unloading',
                    payload: { location: unloadLocation.trim() },
                  })
                  .then(() => setUnloadOpen(false))
              }
            />
          </View>
        }
      >
        <View className="pb-2">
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
            <View className="overflow-hidden rounded-2xl bg-surface-secondary">
              {(granariesQuery.data ?? []).map((g, idx) => {
                const selected = unloadLocation === g.name;
                return (
                  <React.Fragment key={g.id}>
                    {idx > 0 ? <Separator /> : null}
                    <Pressable
                      onPress={() => setUnloadLocation(g.name)}
                      className={cn(
                        'min-h-[48px] flex-row items-center justify-between px-4 py-3',
                        selected ? 'bg-brand-subtle' : 'active:opacity-75',
                      )}
                    >
                      <Text
                        variant="body-sm"
                        tone={selected ? 'brand' : 'default'}
                        className={selected ? 'font-semibold' : ''}
                      >
                        {g.name}
                      </Text>
                      {selected ? <Check size={16} color={colors.brandText} /> : null}
                    </Pressable>
                  </React.Fragment>
                );
              })}
            </View>
          )}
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
        footer={
          pendingCandidate ? (
            <View className="gap-2.5">
              <View className="flex-row gap-3">
                <Button
                  label="仅关联不覆盖"
                  variant="tonal"
                  size="sm"
                  className="flex-1 rounded-full"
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
                />
                <Button
                  label="同步并关联"
                  variant="primary"
                  size="sm"
                  className="flex-[1.3] rounded-full"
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
                />
              </View>
              <Button
                label="返回重选"
                variant="ghost"
                size="sm"
                className="rounded-full"
                disabled={cmdMutation.isPending}
                onPress={() => setPendingCandidate(null)}
              />
            </View>
          ) : undefined
        }
      >
        {pendingCandidate ? (
          <View className="gap-3 pb-2">
            <View className="gap-1 rounded-2xl bg-surface-secondary p-4">
              <Text variant="body-strong" tabular>
                {pendingCandidate.candidate.ticketNo}
              </Text>
              <Text variant="caption" tone="secondary" tabular>
                出单 {formatCandidateTimestamp(pendingCandidate.candidate.issuedAt)} · 净重{' '}
                {pendingCandidate.candidate.finalNet} 吨
              </Text>
            </View>
            <View className="gap-1.5 rounded-2xl bg-warning-subtle p-4">
              <Text variant="caption" tone="warning" className="font-semibold">
                流转单与磅单存在以下差异
              </Text>
              {pendingCandidate.diffs.map((diff, idx) => (
                <Text key={idx} variant="body-sm" tone="warning">
                  • {diff}
                </Text>
              ))}
            </View>
          </View>
        ) : (
          <View className="gap-3 pb-2">
            <FormSwitchRow
              standalone
              control="checkbox"
              tone="brand"
              checked={syncFromTicket}
              onChange={setSyncFromTicket}
              label="存在差异时以磅单为准同步粮种与供应商"
            />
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
              <EmptyState
                title="暂无可关联磅单"
                description="未查询到同厂区同车牌的未占用入库磅单。"
              />
            ) : (
              <View className="overflow-hidden rounded-2xl bg-surface-secondary">
                {(candidatesQuery.data ?? []).map((c: TicketCandidate, idx) => {
                  const issuedLabel = formatCandidateTimestamp(c.issuedAt);
                  const secondLabel = formatCandidateTimestamp(c.secondConfirmedAt);
                  return (
                    <React.Fragment key={`${c.siteCode}-${c.ticketNo}`}>
                      {idx > 0 ? <Separator /> : null}
                      <Pressable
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
                        className="gap-1 px-4 py-3.5 active:opacity-75"
                      >
                        <View className="flex-row items-center justify-between gap-2">
                          <Text variant="body-strong" tabular>
                            {c.ticketNo}
                          </Text>
                          <Text variant="caption" tone="brand" className="font-semibold">
                            点击关联
                          </Text>
                        </View>
                        <Text variant="caption" tone="secondary" tabular>
                          {c.materialName} · {c.partyName || '无供应商'} · 净重 {c.finalNet} 吨
                        </Text>
                        <Text variant="caption" tone="tertiary" tabular>
                          出单 {issuedLabel}
                          {secondLabel !== '—' ? ` · 回磅 ${secondLabel}` : ''}
                        </Text>
                        {c.differences?.length || c.timeWarning ? (
                          <Text variant="caption" tone="warning">
                            {[...(c.differences ?? []), c.timeWarning].filter(Boolean).join('；')}
                          </Text>
                        ) : null}
                      </Pressable>
                    </React.Fragment>
                  );
                })}
              </View>
            )}
          </View>
        )}
      </BottomSheetModal>

      {/* 目测录入/更正弹窗 */}
      <BottomSheetModal
        visible={visualOpen}
        title="目测检验记录"
        onClose={() => setVisualOpen(false)}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={cmdMutation.isPending}
              onPress={() => setVisualOpen(false)}
            />
            <Button
              label="确认提交"
              variant={visualConclusion === 'reject' ? 'destructive' : 'primary'}
              size="sm"
              className="flex-[1.5] rounded-full"
              loading={cmdMutation.isPending}
              disabled={
                (visualConclusion === 'reject' && !visualReason.trim()) ||
                (Boolean(trip?.visualConclusion) && !visualReason.trim())
              }
              onPress={() =>
                cmdMutation
                  .mutateAsync({
                    action: 'record-visual',
                    payload: { conclusion: visualConclusion, reason: visualReason.trim() },
                  })
                  .then(() => setVisualOpen(false))
              }
            />
          </View>
        }
      >
        <View className="gap-3 pb-2">
          <View className="overflow-hidden rounded-2xl bg-surface-secondary">
            <FormChoiceRow
              label="目测结论"
              required
              options={CONCLUSION_OPTIONS}
              value={visualConclusion}
              onChange={setVisualConclusion}
            />
          </View>
          <Input
            label={
              trip?.visualConclusion
                ? '更正原因 *'
                : visualConclusion === 'reject'
                  ? '拒收原因 *'
                  : '说明（选填）'
            }
            placeholder="请输入说明或原因"
            value={visualReason}
            onChangeText={setVisualReason}
            multiline
            clearable
          />
        </View>
      </BottomSheetModal>

      {/* 直接录入化验单弹窗 */}
      <BottomSheetModal
        visible={labOpen}
        title="录入化验结果"
        onClose={() => setLabOpen(false)}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={labCreateMutation.isPending}
              onPress={() => setLabOpen(false)}
            />
            <Button
              label="保存并生效"
              variant={labConclusion === 'reject' ? 'destructive' : 'primary'}
              size="sm"
              className="flex-[1.5] rounded-full"
              loading={labCreateMutation.isPending}
              disabled={!labMetrics.valid || (labConclusion === 'reject' && !labReason.trim())}
              onPress={() => labCreateMutation.mutate()}
            />
          </View>
        }
      >
        <View className="gap-3 pb-2">
          <Input
            label="水分（%）*"
            keyboardType="decimal-pad"
            placeholder="例如 14.50"
            value={labMoisture}
            error={labMetrics.moistureError}
            onChangeText={(t) => setLabMoisture(sanitizeDecimalInput(t))}
          />
          <DeductionPreview
            embedded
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
          <View className="overflow-hidden rounded-2xl bg-surface-secondary">
            <FormChoiceRow
              label="检验结论"
              required
              options={CONCLUSION_OPTIONS}
              value={labConclusion}
              onChange={setLabConclusion}
            />
          </View>
          {labConclusion === 'reject' ? (
            <Input
              label="拒收原因 *"
              placeholder="请输入拒收原因"
              value={labReason}
              onChangeText={setLabReason}
              multiline
              clearable
            />
          ) : null}
        </View>
      </BottomSheetModal>

      {/* 通用原因弹窗（撤回/解绑/作废） */}
      <BottomSheetModal
        visible={reasonSheet !== null}
        title={reasonSheet?.title ?? ''}
        onClose={() => setReasonSheet(null)}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={reasonSubmitting || cmdMutation.isPending}
              onPress={() => setReasonSheet(null)}
            />
            <Button
              label="确认提交"
              variant="destructive"
              size="sm"
              className="flex-[1.5] rounded-full"
              disabled={!reasonInput.trim() || reasonSubmitting || cmdMutation.isPending}
              loading={reasonSubmitting || cmdMutation.isPending}
              onPress={async () => {
                if (!reasonSheet || !reasonInput.trim()) return;
                setReasonSubmitting(true);
                try {
                  await reasonSheet.onConfirm(reasonInput.trim());
                  setReasonSheet(null);
                } catch (err) {
                  toast.error('操作失败', err instanceof Error ? err.message : '请稍后重试');
                } finally {
                  setReasonSubmitting(false);
                }
              }}
            />
          </View>
        }
      >
        <View className="pb-2">
          <Input
            label="操作原因 *"
            placeholder={reasonSheet?.placeholder}
            value={reasonInput}
            onChangeText={setReasonInput}
            multiline
            clearable
          />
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
