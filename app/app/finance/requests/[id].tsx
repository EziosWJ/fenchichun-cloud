import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BellRing,
  ChevronRight,
  CreditCard,
  FileSignature,
  FileText,
  Pencil,
  Receipt,
  RotateCcw,
  Send,
  Stamp,
  Undo2,
  Wallet,
} from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DetailHero,
  FloatingActionDock,
  KeyValueGroup,
  PageHeader,
  ProgressBar,
  ScreenScaffold,
  SectionCard,
  StatusBadge,
  Timeline,
  type OverflowAction,
  type TimelineEntry,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  ConfirmDialog,
  ErrorState,
  LoadingState,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import {
  approveWorkflowTask,
  cashierReturnRequest,
  chaseRequestInvoice,
  confirmBookkeeping,
  fetchPaymentRequestDetail,
  rejectWorkflowTask,
  reversePaymentRecord,
  submitPaymentRequest,
  withdrawPaymentRequest,
} from '@/features/finance/api';
import { summarizePaymentRequestStatus } from '@/features/finance/display';
import {
  BOOKKEEPING_STATUS_META,
  fmtDateTime,
  fmtMoney,
  PAYMENT_METHOD_LABELS,
  WORKFLOW_TASK_STATUS_META,
} from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { hasPermission } from '@/services/permissions';
import { useAuthStore } from '@/stores/auth';

export default function PaymentRequestDetailScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);

  const params = useLocalSearchParams<{ id?: string; taskId?: string }>();
  const requestId = Number(params.id ?? 0);
  const taskIdParam = params.taskId ? Number(params.taskId) : 0;

  const [approvalSheet, setApprovalSheet] = useState<'approve' | 'reject' | null>(null);
  const [approvalComment, setApprovalComment] = useState('');
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [bookkeepTargetId, setBookkeepTargetId] = useState<number | null>(null);
  const [reverseTargetId, setReverseTargetId] = useState<number | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');

  const detailQuery = useQuery({
    queryKey: ['app-fin-request-detail', requestId],
    queryFn: () => fetchPaymentRequestDetail(requestId),
    enabled: Number.isFinite(requestId) && requestId > 0,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['app-fin-request-detail', requestId] });
    void qc.invalidateQueries({ queryKey: ['app-fin-requests'] });
    void qc.invalidateQueries({ queryKey: ['app-wf-pending'] });
    void qc.invalidateQueries({ queryKey: ['app-wf-done'] });
    void qc.invalidateQueries({ queryKey: ['app-cashier-queue'] });
    void qc.invalidateQueries({ queryKey: ['app-payment-records'] });
    void qc.invalidateQueries({ queryKey: ['app-finance-dashboard'] });
  };

  const approveMutation = useMutation({
    mutationFn: ({ id, comment }: { id: number; comment: string }) =>
      approveWorkflowTask(id, comment),
    onSuccess: () => {
      setApprovalSheet(null);
      setApprovalComment('');
      toast.success('已同意', '审批已通过并流转至下一步或出纳待付队列');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('审批失败', err.message),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, comment }: { id: number; comment: string }) =>
      rejectWorkflowTask(id, comment),
    onSuccess: () => {
      setApprovalSheet(null);
      setApprovalComment('');
      toast.info('已驳回', '该申请已退回给业务员修改重提');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('驳回失败', err.message),
  });

  const submitMutation = useMutation({
    mutationFn: () => submitPaymentRequest(requestId),
    onSuccess: () => {
      setSubmitOpen(false);
      toast.success('已提交审批', '付款申请已进入审批流程');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('提交失败', err.message),
  });

  const withdrawMutation = useMutation({
    mutationFn: () => withdrawPaymentRequest(requestId),
    onSuccess: () => {
      setWithdrawOpen(false);
      toast.info('已撤回', '付款申请已撤回，可修改后重新提交');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('撤回失败', err.message),
  });

  const chaseMutation = useMutation({
    mutationFn: () => chaseRequestInvoice(requestId),
    onSuccess: () => toast.success('已提醒', '已向相关人员发送催票通知'),
    onError: (err: Error) => toast.error('催票失败', err.message),
  });

  const returnMutation = useMutation({
    mutationFn: (reason: string) => cashierReturnRequest(requestId, reason),
    onSuccess: () => {
      setReturnOpen(false);
      setReturnReason('');
      toast.info('已退回', '单据已退回给申请人修改');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('退回失败', err.message),
  });

  const bookkeepMutation = useMutation({
    mutationFn: (recordId: number) => confirmBookkeeping(recordId),
    onSuccess: () => {
      setBookkeepTargetId(null);
      toast.success('已确认记账', '该实付流水已永久锁定');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('记账失败', err.message),
  });

  const reverseMutation = useMutation({
    mutationFn: ({ recordId, reason }: { recordId: number; reason: string }) =>
      reversePaymentRecord(recordId, reason),
    onSuccess: () => {
      setReverseTargetId(null);
      setReverseReason('');
      toast.success('已红冲', '已生成负向冲销流水并回滚账户余额');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('红冲失败', err.message),
  });

  const req = detailQuery.data;

  const activePendingTask = useMemo(() => {
    if (!permissions.includes('finance:approvals')) return undefined;
    const tasks = req?.workflowInstance?.tasks ?? [];
    if (taskIdParam > 0) {
      const byParam = tasks.find(
        (t) => t.id === taskIdParam && t.assigneeId === user?.id && t.status === 'PENDING',
      );
      if (byParam) return byParam;
    }
    if (!user?.id) return undefined;
    return tasks.find((t) => t.assigneeId === user.id && t.status === 'PENDING');
  }, [req, taskIdParam, user, permissions]);

  const reversedRecordIds = useMemo(() => {
    const set = new Set<number>();
    for (const r of req?.paymentRecords ?? []) {
      if (r.recordType === 'REVERSAL' && r.reversalOfId) {
        set.add(r.reversalOfId);
      }
    }
    return set;
  }, [req?.paymentRecords]);

  const canBookkeep = hasPermission(permissions, ['finance:bookkeeping']);
  const canCashier = hasPermission(permissions, ['finance:cashier']);
  const isApplicant = Boolean(user?.id && req?.applicantId === user.id);

  const remainingToPay = req ? Math.max(0, Number(req.amount) - Number(req.paidAmount)) : 0;
  const unbilledAmount = req ? Math.max(0, Number(req.paidAmount) - Number(req.invoicedAmount)) : 0;

  const statusSummary = req ? summarizePaymentRequestStatus(req) : null;
  const canEditOrSubmit = Boolean(
    req &&
      isApplicant &&
      (req.auditStatus === 'DRAFT' ||
        req.auditStatus === 'REJECTED' ||
        req.auditStatus === 'WITHDRAWN'),
  );
  const canWithdraw = Boolean(req && isApplicant && req.auditStatus === 'PENDING');
  const canCashierAct = Boolean(
    req && canCashier && req.auditStatus === 'APPROVED' && req.payStatus !== 'PAID',
  );
  const canChase = Boolean(statusSummary?.canChaseInvoice);

  const primaryBarMode: 'approve' | 'cashier' | 'applicant-edit' | 'applicant-withdraw' | null =
    activePendingTask
      ? 'approve'
      : canCashierAct
        ? 'cashier'
        : canEditOrSubmit
          ? 'applicant-edit'
          : canWithdraw
            ? 'applicant-withdraw'
            : null;

  const overflowActions = useMemo<OverflowAction[]>(() => {
    if (!req) return [];
    const list: OverflowAction[] = [];

    if (canEditOrSubmit && primaryBarMode !== 'applicant-edit') {
      list.push({
        key: 'edit',
        label: '编辑修改',
        icon: Pencil,
        disabled: isOffline,
        onPress: () => router.push(`/finance/requests?editId=${req.id}` as Href),
      });
      list.push({
        key: 'submit',
        label: '提交审批',
        icon: Send,
        disabled: isOffline || submitMutation.isPending,
        onPress: () => setSubmitOpen(true),
      });
    }

    if (canWithdraw && primaryBarMode !== 'applicant-withdraw') {
      list.push({
        key: 'withdraw',
        label: '撤回审批申请',
        icon: Undo2,
        destructive: true,
        disabled: isOffline || withdrawMutation.isPending,
        onPress: () => setWithdrawOpen(true),
      });
    }

    if (canCashierAct && primaryBarMode !== 'cashier') {
      list.push({
        key: 'cashier-pay',
        label: '登记实付',
        icon: Wallet,
        disabled: isOffline,
        onPress: () => router.push(`/finance/cashier?requestId=${req.id}` as Href),
      });
      list.push({
        key: 'cashier-return',
        label: '退回修改',
        icon: RotateCcw,
        destructive: true,
        disabled: isOffline || returnMutation.isPending,
        onPress: () => {
          setReturnReason('');
          setReturnOpen(true);
        },
      });
    }

    if (canChase) {
      list.push({
        key: 'chase-invoice',
        label: '催促回票',
        icon: BellRing,
        disabled: isOffline || chaseMutation.isPending,
        onPress: () => chaseMutation.mutate(),
      });
    }

    return list;
  }, [
    req,
    canEditOrSubmit,
    canWithdraw,
    canCashierAct,
    canChase,
    primaryBarMode,
    isOffline,
    router,
    submitMutation.isPending,
    withdrawMutation.isPending,
    returnMutation.isPending,
    chaseMutation,
  ]);

  const dockFooter = useMemo(() => {
    if (!req || !primaryBarMode) return undefined;

    if (primaryBarMode === 'approve' && activePendingTask) {
      return (
        <FloatingActionDock
          hint={`待您审批 · ${activePendingTask.nodeName}`}
          secondary={{
            label: '驳回',
            destructive: true,
            disabled: isOffline || approveMutation.isPending || rejectMutation.isPending,
            onPress: () => {
              setApprovalComment('');
              setApprovalSheet('reject');
            },
          }}
          primary={{
            label: '同意付款',
            icon: 'check',
            disabled: isOffline || approveMutation.isPending || rejectMutation.isPending,
            onPress: () => {
              setApprovalComment('');
              setApprovalSheet('approve');
            },
          }}
        />
      );
    }

    if (primaryBarMode === 'cashier') {
      return (
        <FloatingActionDock
          secondary={{
            label: '退回修改',
            destructive: true,
            disabled: isOffline || returnMutation.isPending,
            onPress: () => {
              setReturnReason('');
              setReturnOpen(true);
            },
          }}
          primary={{
            label: '登记实付',
            icon: 'arrow',
            disabled: isOffline,
            onPress: () => router.push(`/finance/cashier?requestId=${req.id}` as Href),
          }}
        />
      );
    }

    if (primaryBarMode === 'applicant-edit') {
      return (
        <FloatingActionDock
          secondary={{
            label: '编辑修改',
            disabled: isOffline,
            onPress: () => router.push(`/finance/requests?editId=${req.id}` as Href),
          }}
          primary={{
            label: '提交审批',
            icon: 'arrow',
            disabled: isOffline || submitMutation.isPending,
            loading: submitMutation.isPending,
            onPress: () => setSubmitOpen(true),
          }}
        />
      );
    }

    return (
      <FloatingActionDock
        primary={{
          label: '撤回审批申请',
          destructive: true,
          icon: 'none',
          disabled: isOffline || withdrawMutation.isPending,
          loading: withdrawMutation.isPending,
          onPress: () => setWithdrawOpen(true),
        }}
      />
    );
  }, [
    req,
    primaryBarMode,
    activePendingTask,
    isOffline,
    approveMutation.isPending,
    rejectMutation.isPending,
    returnMutation.isPending,
    submitMutation.isPending,
    withdrawMutation.isPending,
    router,
  ]);

  const timelineEntries = useMemo<TimelineEntry[]>(() => {
    return (req?.workflowInstance?.tasks ?? []).map((task) => {
      const meta = WORKFLOW_TASK_STATUS_META[task.status] ?? {
        label: task.status,
        tone: 'neutral' as const,
      };
      const state: TimelineEntry['state'] =
        task.status === 'APPROVED'
          ? 'done'
          : task.status === 'REJECTED'
            ? 'danger'
            : task.status === 'PENDING'
              ? 'current'
              : 'pending';
      return {
        id: task.id,
        title: `${task.stepOrder}. ${task.nodeName}`,
        statusLabel: meta.label,
        statusTone: meta.tone,
        actor: `审批人：${task.assigneeName || `用户 #${task.assigneeId}`}`,
        time: task.actedAt ? fmtDateTime(task.actedAt) : undefined,
        note: task.comment ? `意见：${task.comment}` : undefined,
        state,
      };
    });
  }, [req?.workflowInstance?.tasks]);

  const showHero = Boolean(req && !detailQuery.isLoading && !detailQuery.isError);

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
          title="付款申请详情"
          onBack={() => safeBack(router, '/finance/requests')}
          actions={overflowActions}
        />
      }
      footer={dockFooter}
      refreshing={detailQuery.isRefetching}
      onRefresh={() => void detailQuery.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {detailQuery.isLoading ? (
        <LoadingState message="正在加载单据详情..." />
      ) : detailQuery.isError || !req || !statusSummary ? (
        <ErrorState
          title="加载详情失败"
          message={
            detailQuery.error instanceof Error ? detailQuery.error.message : '单据不存在或无权查看'
          }
          onRetry={() => void detailQuery.refetch()}
        />
      ) : (
        <>
          <DetailHero
            eyebrow={`${req.requestNo} · ${req.expenseTypeName || '费用付款'}`}
            title={req.payeeNameSnapshot}
            primaryLabel="申请金额"
            primaryValue={`¥ ${fmtMoney(req.amount)}`}
            statusSlot={
              <>
                <StatusBadge
                  variant="frosted"
                  label={statusSummary.badge.label}
                  tone={statusSummary.badge.tone}
                />
                {statusSummary.alertBadge ? (
                  <StatusBadge
                    variant="frosted"
                    label={statusSummary.alertBadge.label}
                    tone={statusSummary.alertBadge.tone}
                  />
                ) : null}
                {statusSummary.secondaryText ? (
                  <StatusBadge
                    variant="frosted"
                    label={statusSummary.secondaryText}
                    tone="neutral"
                  />
                ) : null}
              </>
            }
            alertText={
              req.isOverBudget && req.overBudgetReason
                ? `超额说明：${req.overBudgetReason}`
                : undefined
            }
            metrics={[
              { label: '已实付', value: `¥${fmtMoney(req.paidAmount)}` },
              { label: '待付款', value: `¥${fmtMoney(remainingToPay)}` },
              { label: '已回票', value: `¥${fmtMoney(req.invoicedAmount)}` },
              {
                label: '当前欠票',
                value: `¥${fmtMoney(req.invoiceStatus === 'NOT_REQUIRED' ? 0 : unbilledAmount)}`,
                tone:
                  unbilledAmount > 0 && req.invoiceStatus !== 'NOT_REQUIRED' ? 'danger' : 'default',
              },
            ]}
          />

          <View className="-mt-4 gap-3">
            <SectionCard title="申请单信息" icon={FileText}>
              <KeyValueGroup
                divided
                items={[
                  { label: '付款主体', value: req.companyName || `主体 #${req.companyId}` },
                  {
                    label: '申请人',
                    value: `${req.applicantName || `用户 #${req.applicantId ?? '-'}`}${
                      req.deptName ? ` · ${req.deptName}` : ''
                    }`,
                  },
                  { label: '收款开户行', value: req.payeeBankSnapshot || '未指定开户行' },
                  {
                    label: '收款账号',
                    value: req.payeeAccountSnapshot || '未指定账号',
                    tabular: true,
                  },
                  { label: '付款事由', value: req.purpose },
                  { label: '创建时间', value: fmtDateTime(req.createdAt), tabular: true },
                ]}
              />
            </SectionCard>

            {req.contractBrief ? (
              <SectionCard title="关联合同" icon={FileSignature} contentPadding="none">
                <Pressable
                  onPress={() =>
                    router.push(`/finance/contracts/${req.contractBrief!.contractId}` as Href)
                  }
                  accessibilityRole="button"
                  className="gap-2.5 px-4 pb-4 pt-1 active:bg-surface-secondary"
                >
                  <View className="flex-row items-center justify-between gap-2">
                    <Text variant="body-sm" className="flex-1 font-medium" numberOfLines={1}>
                      {req.contractBrief.contractNo} · {req.contractBrief.title}
                    </Text>
                    <ChevronRight size={17} color={colors.foregroundTertiary} />
                  </View>
                  <ProgressBar ratio={req.contractBrief.paidRatio} tone="bronze" />
                  <Text variant="caption" tone="secondary" tabular>
                    总额 ¥{fmtMoney(req.contractBrief.totalAmount)} · 已付{' '}
                    {Math.round(req.contractBrief.paidRatio * 100)}% · 欠票 ¥
                    {fmtMoney(req.contractBrief.unbilledAmount)}
                  </Text>
                </Pressable>
              </SectionCard>
            ) : null}

            <SectionCard title="审批轨迹" icon={Stamp}>
              <Timeline
                entries={timelineEntries}
                emptyText="暂无审批节点记录（草稿或未发起审批）"
              />
            </SectionCard>

            <SectionCard
              title="实付流水"
              icon={CreditCard}
              meta={(req.paymentRecords?.length ?? 0) > 0 ? `${req.paymentRecords!.length} 笔` : undefined}
              contentPadding={(req.paymentRecords?.length ?? 0) > 0 ? 'none' : 'md'}
            >
              {(req.paymentRecords ?? []).length === 0 ? (
                <Text variant="body-sm" tone="secondary">
                  暂无实付流水
                </Text>
              ) : (
                (req.paymentRecords ?? []).map((rec, idx) => {
                  const isReversal = rec.recordType === 'REVERSAL';
                  const isReversed = reversedRecordIds.has(rec.id);
                  const bkMeta = BOOKKEEPING_STATUS_META[rec.bookkeepingStatus] ?? {
                    label: rec.bookkeepingStatus,
                    tone: 'neutral' as const,
                  };
                  return (
                    <React.Fragment key={rec.id}>
                      {idx > 0 ? <Separator /> : null}
                      <View className="gap-1.5 px-4 py-3.5">
                        <View className="flex-row items-center justify-between gap-2">
                          <View className="flex-1 flex-row flex-wrap items-center gap-1.5">
                            <StatusBadge
                              label={
                                isReversal
                                  ? '红冲冲销'
                                  : PAYMENT_METHOD_LABELS[rec.paymentMethod] ?? rec.paymentMethod
                              }
                              tone={isReversal ? 'warning' : 'info'}
                            />
                            <StatusBadge label={bkMeta.label} tone={bkMeta.tone} />
                            {isReversed ? <StatusBadge label="已被红冲" tone="danger" /> : null}
                          </View>
                          <Text
                            variant="title-sm"
                            tabular
                            tone={isReversal ? 'danger' : 'default'}
                            className="font-semibold"
                          >
                            ¥ {fmtMoney(rec.amount)}
                          </Text>
                        </View>

                        <Text variant="caption" tone="secondary" tabular>
                          {rec.bankAccountName || `账户 #${rec.bankAccountId}`} · {rec.payDate}
                        </Text>
                        <Text variant="caption" tone="tertiary" tabular>
                          出纳：{rec.cashierName || `用户 #${rec.cashierId}`}
                          {rec.billNo ? ` · 票据 ${rec.billNo}` : ''}
                          {rec.maturityDate ? `（到期 ${rec.maturityDate}）` : ''}
                        </Text>
                        {rec.remark ? (
                          <Text variant="caption" tone="secondary">
                            备注：{rec.remark}
                          </Text>
                        ) : null}

                        {canBookkeep && !isReversal ? (
                          <View className="mt-1 flex-row gap-2">
                            {rec.bookkeepingStatus === 'UNCONFIRMED' ? (
                              <Button
                                size="sm"
                                variant="tonal"
                                disabled={isOffline || bookkeepMutation.isPending}
                                onPress={() => setBookkeepTargetId(rec.id)}
                              >
                                确认记账
                              </Button>
                            ) : null}
                            {!isReversed ? (
                              <Button
                                size="sm"
                                variant="tonal"
                                textClassName="text-danger-foreground"
                                disabled={isOffline || reverseMutation.isPending}
                                onPress={() => {
                                  setReverseTargetId(rec.id);
                                  setReverseReason('');
                                }}
                              >
                                红冲
                              </Button>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                    </React.Fragment>
                  );
                })
              )}
            </SectionCard>

            <SectionCard
              title="发票核销"
              icon={Receipt}
              meta={
                (req.invoiceAllocations?.length ?? 0) > 0
                  ? `${req.invoiceAllocations!.length} 张`
                  : undefined
              }
              contentPadding={(req.invoiceAllocations?.length ?? 0) > 0 ? 'none' : 'md'}
            >
              {(req.invoiceAllocations ?? []).length === 0 ? (
                <Text variant="body-sm" tone="secondary">
                  {req.invoiceStatus === 'NOT_REQUIRED' ? '本单无需开票' : '暂未核销发票'}
                </Text>
              ) : (
                (req.invoiceAllocations ?? []).map((alloc, idx) => (
                  <React.Fragment key={alloc.id}>
                    {idx > 0 ? <Separator /> : null}
                    <View className="gap-1 px-4 py-3.5">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text variant="body-strong" tabular className="font-medium">
                          {alloc.invoiceNo || `发票 #${alloc.invoiceId}`}
                        </Text>
                        <Text variant="body-strong" tabular tone="brand" className="font-semibold">
                          ¥ {fmtMoney(alloc.allocatedAmount)}
                        </Text>
                      </View>
                      <Text variant="caption" tone="secondary" tabular>
                        {alloc.sellerName || '-'} · {alloc.invoiceDate || '-'}
                      </Text>
                      {alloc.invoiceTotal ? (
                        <Text variant="caption" tone="tertiary" tabular>
                          价税合计 ¥{fmtMoney(alloc.invoiceTotal)}
                          {alloc.invoiceCode ? ` · 代码 ${alloc.invoiceCode}` : ''}
                        </Text>
                      ) : null}
                    </View>
                  </React.Fragment>
                ))
              )}
            </SectionCard>
          </View>
        </>
      )}

      {/* 审批意见抽屉 */}
      <BottomSheetModal
        visible={approvalSheet !== null && Boolean(activePendingTask)}
        title={approvalSheet === 'reject' ? '驳回付款申请' : '同意付款申请'}
        onClose={() => setApprovalSheet(null)}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={approveMutation.isPending || rejectMutation.isPending}
              onPress={() => setApprovalSheet(null)}
            />
            <Button
              label={approvalSheet === 'reject' ? '确认驳回' : '确认同意'}
              variant={approvalSheet === 'reject' ? 'destructive' : 'primary'}
              size="sm"
              className="flex-[1.5] rounded-full"
              loading={approveMutation.isPending || rejectMutation.isPending}
              onPress={() => {
                if (!activePendingTask) return;
                if (approvalSheet === 'reject') {
                  if (!approvalComment.trim()) {
                    toast.warning('请填写原因', '驳回申请时请填写驳回原因');
                    return;
                  }
                  rejectMutation.mutate({
                    id: activePendingTask.id,
                    comment: approvalComment.trim(),
                  });
                } else {
                  approveMutation.mutate({
                    id: activePendingTask.id,
                    comment: approvalComment.trim() || '同意',
                  });
                }
              }}
            />
          </View>
        }
      >
        <View className="pb-2">
          <Input
            label={approvalSheet === 'reject' ? '驳回原因 *' : '审批意见（选填）'}
            value={approvalComment}
            onChangeText={setApprovalComment}
            placeholder={approvalSheet === 'reject' ? '请填写驳回原因' : '默认“同意”'}
            multiline
            clearable
          />
        </View>
      </BottomSheetModal>

      <ConfirmDialog
        visible={submitOpen}
        title="提交审批"
        description="确认将本付款申请提交审批流程吗？"
        confirmLabel="确认提交"
        loading={submitMutation.isPending}
        onCancel={() => setSubmitOpen(false)}
        onConfirm={() => submitMutation.mutate()}
      />

      <ConfirmDialog
        visible={withdrawOpen}
        title="撤回付款申请"
        description="撤回后审批流程将终止，您可以修改单据后重新提交。"
        confirmLabel="确认撤回"
        destructive
        loading={withdrawMutation.isPending}
        onCancel={() => setWithdrawOpen(false)}
        onConfirm={() => withdrawMutation.mutate()}
      />

      <ConfirmDialog
        visible={bookkeepTargetId !== null}
        title="确认记账并锁定？"
        description="确认记账后该实付流水将永久锁定，禁止修改或删除，后续纠错仅可通过红冲处理。"
        confirmLabel="确认记账"
        loading={bookkeepMutation.isPending}
        onCancel={() => setBookkeepTargetId(null)}
        onConfirm={() => {
          if (bookkeepTargetId) bookkeepMutation.mutate(bookkeepTargetId);
        }}
      />

      <BottomSheetModal
        visible={reverseTargetId !== null}
        title="实付流水红冲"
        onClose={() => setReverseTargetId(null)}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={reverseMutation.isPending}
              onPress={() => setReverseTargetId(null)}
            />
            <Button
              label="确认红冲"
              variant="destructive"
              size="sm"
              className="flex-[1.5] rounded-full"
              loading={reverseMutation.isPending}
              onPress={() => {
                if (!reverseReason.trim()) {
                  toast.warning('请填写原因', '红冲原因不能为空');
                  return;
                }
                if (reverseTargetId) {
                  reverseMutation.mutate({
                    recordId: reverseTargetId,
                    reason: reverseReason.trim(),
                  });
                }
              }}
            />
          </View>
        }
      >
        <View className="gap-3 pb-2">
          <Text variant="body-sm" tone="secondary">
            红冲将生成负向冲销流水，并原子回滚资金账户余额与申请单已付金额。
          </Text>
          <Input
            label="红冲原因 *"
            value={reverseReason}
            onChangeText={setReverseReason}
            placeholder="请填写红冲原因"
            multiline
            clearable
          />
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={returnOpen}
        title="出纳退回申请"
        onClose={() => setReturnOpen(false)}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={returnMutation.isPending}
              onPress={() => setReturnOpen(false)}
            />
            <Button
              label="确认退回"
              variant="destructive"
              size="sm"
              className="flex-[1.5] rounded-full"
              loading={returnMutation.isPending}
              onPress={() => {
                if (!returnReason.trim()) {
                  toast.warning('请填写原因', '退回原因不能为空');
                  return;
                }
                returnMutation.mutate(returnReason.trim());
              }}
            />
          </View>
        }
      >
        <View className="gap-3 pb-2">
          <Text variant="body-sm" tone="secondary">
            退回后单据将恢复为驳回状态，由申请人修改后重新提交审批。
          </Text>
          <Input
            label="退回原因 *"
            value={returnReason}
            onChangeText={setReturnReason}
            placeholder="请填写退回原因"
            multiline
            clearable
          />
        </View>
      </BottomSheetModal>
    </ScreenScaffold>
  );
}
