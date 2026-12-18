import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronRight, Circle, X } from 'lucide-react-native';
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
import { TriStateBadges } from '@/components/business';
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
      toast.success('已同意', '审批已通过并流转至下一步或出纳待付队列');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('审批失败', err.message),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, comment }: { id: number; comment: string }) =>
      rejectWorkflowTask(id, comment),
    onSuccess: () => {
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
    if(!permissions.includes('finance:approvals'))return undefined;
    const tasks = req?.workflowInstance?.tasks ?? [];
    if (taskIdParam > 0) {
      const byParam = tasks.find((t) => t.id === taskIdParam && t.assigneeId===user?.id && t.status === 'PENDING');
      if (byParam) return byParam;
    }
    if (!user?.id) return undefined;
    return tasks.find((t) => t.assigneeId === user.id && t.status === 'PENDING');
  }, [req, taskIdParam, user,permissions]);

  const reversedRecordIds = useMemo(() => {
    const set = new Set<number>();
    for (const r of req?.paymentRecords ?? []) {
      if (r.recordType === 'REVERSAL' && r.reversalOfId) {
        set.add(r.reversalOfId);
      }
    }
    return set;
  }, [req?.paymentRecords]);

  const canBookkeep =
    hasPermission(permissions, ['finance:bookkeeping']);
  const canCashier =
    hasPermission(permissions, ['finance:cashier']);
  const isApplicant = Boolean(user?.id && req?.applicantId === user.id);

  const remainingToPay = req ? Math.max(0, Number(req.amount) - Number(req.paidAmount)) : 0;
  const unbilledAmount = req ? Math.max(0, Number(req.paidAmount) - Number(req.invoicedAmount)) : 0;

  return (
    <ScreenScaffold
      scroll
      refreshing={detailQuery.isRefetching}
      onRefresh={() => void detailQuery.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="付款申请详情"
        subtitle={req ? req.requestNo : '查看审批轨迹、实付流水与发票核销明细'}
        onBack={() => safeBack(router, '/finance/requests')}
      />

      {detailQuery.isLoading ? (
        <LoadingState message="正在加载单据详情..." />
      ) : detailQuery.isError || !req ? (
        <ErrorState
          title="加载详情失败"
          message={detailQuery.error instanceof Error ? detailQuery.error.message : '单据不存在或无权查看'}
          onRetry={() => void detailQuery.refetch()}
        />
      ) : (
        <View className="gap-5 pb-6">
          {/* 顶部金额与三态概览 */}
          <View className="rounded-2xl border border-border bg-surface p-4 gap-3">
            <View className="flex-row items-start justify-between gap-2">
              <View className="flex-1">
                <Text variant="caption" tone="secondary">
                  {req.requestNo} · {req.expenseTypeName || '费用付款'}
                </Text>
                <Text variant="title-sm" className="mt-0.5">
                  {req.payeeNameSnapshot}
                </Text>
              </View>
              <View className="items-end">
                <Text variant="title" tabular>
                  ¥ {fmtMoney(req.amount)}
                </Text>
                {req.isOverBudget ? (
                  <StatusBadge label="超额预警" tone="danger" className="mt-1" />
                ) : null}
              </View>
            </View>

            <TriStateBadges
              auditStatus={req.auditStatus}
              payStatus={req.payStatus}
              invoiceStatus={req.invoiceStatus}
            />

            {req.isOverBudget && req.overBudgetReason ? (
              <View className="rounded-xl border border-danger-border bg-danger-subtle px-3 py-2">
                <Text variant="caption" tone="danger">
                  超额说明：{req.overBudgetReason}
                </Text>
              </View>
            ) : null}

            <Separator />

            <View className="flex-row justify-between">
              <View className="flex-1">
                <Text variant="caption" tone="secondary">已实付</Text>
                <Text variant="body-strong" tabular className="mt-0.5">
                  ¥ {fmtMoney(req.paidAmount)}
                </Text>
              </View>
              <View className="flex-1">
                <Text variant="caption" tone="secondary">待付款</Text>
                <Text variant="body-strong" tabular className="mt-0.5">
                  ¥ {fmtMoney(remainingToPay)}
                </Text>
              </View>
              <View className="flex-1">
                <Text variant="caption" tone="secondary">已回票</Text>
                <Text variant="body-strong" tabular className="mt-0.5">
                  ¥ {fmtMoney(req.invoicedAmount)}
                </Text>
              </View>
              <View className="flex-1 items-end">
                <Text variant="caption" tone="secondary">当前欠票</Text>
                <Text
                  variant="body-strong"
                  tabular
                  tone={unbilledAmount > 0 && req.invoiceStatus !== 'NOT_REQUIRED' ? 'danger' : 'default'}
                  className="mt-0.5"
                >
                  ¥ {fmtMoney(req.invoiceStatus === 'NOT_REQUIRED' ? 0 : unbilledAmount)}
                </Text>
              </View>
            </View>
          </View>

          {/* 快捷待我审批操作区 */}
          {activePendingTask ? (
            <View className="rounded-2xl border border-brand-text/30 bg-brand-subtle/40 p-4 gap-3">
              <Text variant="body-strong" tone="brand">
                待您审批：{activePendingTask.nodeName}
              </Text>
              <Input
                value={approvalComment}
                onChangeText={setApprovalComment}
                placeholder="审批意见（驳回必填）"
              />
              <View className="flex-row gap-3">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isOffline || approveMutation.isPending || rejectMutation.isPending}
                  onPress={() => {
                    if (!approvalComment.trim()) {
                      toast.warning('请填写原因', '驳回申请时请填写驳回原因');
                      return;
                    }
                    rejectMutation.mutate({
                      id: activePendingTask.id,
                      comment: approvalComment.trim(),
                    });
                  }}
                >
                  驳回
                </Button>
                <Button
                  className="flex-1"
                  disabled={isOffline || approveMutation.isPending || rejectMutation.isPending}
                  loading={approveMutation.isPending}
                  onPress={() =>
                    approveMutation.mutate({
                      id: activePendingTask.id,
                      comment: approvalComment.trim() || '同意',
                    })
                  }
                >
                  同意付款
                </Button>
              </View>
            </View>
          ) : null}

          {/* 业务基本信息 */}
          <View>
            <SectionHeader title="申请单信息" />
            <View className="rounded-2xl border border-border bg-surface p-4 gap-2.5">
              <InfoRow label="付款主体" value={req.companyName || `主体 #${req.companyId}`} />
              <InfoRow
                label="申请人"
                value={`${req.applicantName || `用户 #${req.applicantId ?? '-'}`}${req.deptName ? `（${req.deptName}）` : ''}`}
              />
              <InfoRow label="收款开户行" value={req.payeeBankSnapshot || '未指定开户行'} />
              <InfoRow label="收款账号" value={req.payeeAccountSnapshot || '未指定账号'} tabular />
              <InfoRow label="付款事由" value={req.purpose} />
              <InfoRow label="创建时间" value={fmtDateTime(req.createdAt)} tabular />
            </View>
          </View>

          {/* 关联合同卡片（可下钻） */}
          {req.contractBrief ? (
            <View>
              <SectionHeader title="关联合同" description="点击查看合同全量执行进度与分期计划" />
              <Pressable
                onPress={() => router.push(`/finance/contracts/${req.contractBrief!.contractId}` as Href)}
                accessibilityRole="button"
                className="rounded-2xl border border-border bg-surface p-4 gap-2.5 active:bg-surface-secondary"
              >
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-1">
                    <Text variant="caption" tone="secondary">
                      {req.contractBrief.contractNo}
                    </Text>
                    <Text variant="body-strong" className="mt-0.5">
                      {req.contractBrief.title}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={colors.foregroundTertiary} />
                </View>
                <View className="flex-row justify-between">
                  <Text variant="caption" tone="secondary" tabular>
                    合同额 ¥{fmtMoney(req.contractBrief.totalAmount)}
                  </Text>
                  <Text variant="caption" tone="secondary" tabular>
                    已付 ¥{fmtMoney(req.contractBrief.paidAmount)}（{Math.round(req.contractBrief.paidRatio * 100)}%）
                  </Text>
                  <Text
                    variant="caption"
                    tone={Number(req.contractBrief.unbilledAmount) > 0 ? 'danger' : 'secondary'}
                    tabular
                  >
                    欠票 ¥{fmtMoney(req.contractBrief.unbilledAmount)}
                  </Text>
                </View>
              </Pressable>
            </View>
          ) : null}

          {/* 审批轨迹时间线 */}
          <View>
            <SectionHeader title="审批轨迹" />
            <View className="rounded-2xl border border-border bg-surface p-4">
              {(req.workflowInstance?.tasks ?? []).length === 0 ? (
                <Text variant="body-sm" tone="secondary">
                  暂无审批节点记录（草稿或未发起审批）
                </Text>
              ) : (
                (req.workflowInstance?.tasks ?? []).map((task, idx, arr) => {
                  const isLast = idx === arr.length - 1;
                  const meta = WORKFLOW_TASK_STATUS_META[task.status] ?? {
                    label: task.status,
                    tone: 'neutral' as const,
                  };
                  return (
                    <View key={task.id} className="flex-row gap-3">
                      <View className="items-center">
                        <View
                          className={cn(
                            'h-7 w-7 items-center justify-center rounded-full border',
                            task.status === 'APPROVED'
                              ? 'border-success-border bg-success-subtle'
                              : task.status === 'REJECTED'
                                ? 'border-danger-border bg-danger-subtle'
                                : task.status === 'PENDING'
                                  ? 'border-brand-text bg-brand-subtle'
                                  : 'border-border bg-surface-secondary',
                          )}
                        >
                          {task.status === 'APPROVED' ? (
                            <Check size={14} color={colors.successForeground} />
                          ) : task.status === 'REJECTED' ? (
                            <X size={14} color={colors.dangerForeground} />
                          ) : (
                            <Circle
                              size={9}
                              color={
                                task.status === 'PENDING'
                                  ? colors.brandText
                                  : colors.foregroundTertiary
                              }
                            />
                          )}
                        </View>
                        {!isLast ? <View className="my-1 w-[1px] flex-1 bg-border" /> : null}
                      </View>
                      <View className={cn('flex-1 gap-1', !isLast && 'pb-4')}>
                        <View className="flex-row items-center justify-between gap-2">
                          <Text variant="body-strong">
                            {task.stepOrder}. {task.nodeName}
                          </Text>
                          <StatusBadge label={meta.label} tone={meta.tone} />
                        </View>
                        <Text variant="caption" tone="secondary">
                          审批人：{task.assigneeName || `用户 #${task.assigneeId}`}
                          {task.actedAt ? ` · ${fmtDateTime(task.actedAt)}` : ''}
                        </Text>
                        {task.comment ? (
                          <View className="mt-1 rounded-lg bg-surface-secondary px-2.5 py-1.5">
                            <Text variant="caption">意见：{task.comment}</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </View>

          {/* 实付流水明细 */}
          <View>
            <SectionHeader title="实付流水" description="出纳实付、记账锁定与红冲记录" />
            {(req.paymentRecords ?? []).length === 0 ? (
              <EmptyState title="暂无实付流水" description="审批通过后由出纳登记实际付款。" />
            ) : (
              <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                {(req.paymentRecords ?? []).map((rec, idx) => {
                  const isReversal = rec.recordType === 'REVERSAL';
                  const isReversed = reversedRecordIds.has(rec.id);
                  const bkMeta = BOOKKEEPING_STATUS_META[rec.bookkeepingStatus] ?? {
                    label: rec.bookkeepingStatus,
                    tone: 'neutral' as const,
                  };
                  return (
                    <React.Fragment key={rec.id}>
                      {idx > 0 ? <Separator /> : null}
                      <View className="p-4 gap-2">
                        <View className="flex-row items-center justify-between gap-2">
                          <View className="flex-row items-center gap-2">
                            <StatusBadge
                              label={isReversal ? '红冲冲销' : PAYMENT_METHOD_LABELS[rec.paymentMethod] ?? rec.paymentMethod}
                              tone={isReversal ? 'warning' : 'info'}
                            />
                            <StatusBadge label={bkMeta.label} tone={bkMeta.tone} />
                            {isReversed ? <StatusBadge label="已被红冲" tone="danger" /> : null}
                          </View>
                          <Text
                            variant="title-sm"
                            tabular
                            tone={isReversal ? 'danger' : 'default'}
                          >
                            ¥ {fmtMoney(rec.amount)}
                          </Text>
                        </View>

                        <Text variant="caption" tone="secondary">
                          付款账户：{rec.bankAccountName || `账户 #${rec.bankAccountId}`} · 付款日 {rec.payDate}
                        </Text>
                        <Text variant="caption" tone="secondary">
                          出纳：{rec.cashierName || `用户 #${rec.cashierId}`}
                          {rec.billNo ? ` · 票据号 ${rec.billNo}` : ''}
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
                                variant="secondary"
                                disabled={isOffline || bookkeepMutation.isPending}
                                onPress={() => setBookkeepTargetId(rec.id)}
                              >
                                确认记账
                              </Button>
                            ) : null}
                            {!isReversed ? (
                              <Button
                                size="sm"
                                variant="destructive"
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
                })}
              </View>
            )}
          </View>

          {/* 关联发票核销明细 */}
          <View>
            <SectionHeader title="发票核销明细" />
            {(req.invoiceAllocations ?? []).length === 0 ? (
              <EmptyState
                title={req.invoiceStatus === 'NOT_REQUIRED' ? '本单无需开票' : '暂未核销发票'}
                description={
                  req.invoiceStatus === 'NOT_REQUIRED'
                    ? '费用类型已设为默认无需发票。'
                    : '财务建档发票并完成核销后将显示在此处。'
                }
              />
            ) : (
              <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                {(req.invoiceAllocations ?? []).map((alloc, idx) => (
                  <React.Fragment key={alloc.id}>
                    {idx > 0 ? <Separator /> : null}
                    <View className="p-4 gap-1">
                      <View className="flex-row items-center justify-between">
                        <Text variant="body-strong" tabular>
                          发票号：{alloc.invoiceNo || `#${alloc.invoiceId}`}
                        </Text>
                        <Text variant="body-strong" tabular tone="brand">
                          核销 ¥ {fmtMoney(alloc.allocatedAmount)}
                        </Text>
                      </View>
                      <Text variant="caption" tone="secondary">
                        销方：{alloc.sellerName || '-'} · 开票日 {alloc.invoiceDate || '-'}
                      </Text>
                      {alloc.invoiceTotal ? (
                        <Text variant="caption" tone="secondary" tabular>
                          发票价税合计 ¥{fmtMoney(alloc.invoiceTotal)}
                          {alloc.invoiceCode ? ` · 代码 ${alloc.invoiceCode}` : ''}
                        </Text>
                      ) : null}
                    </View>
                  </React.Fragment>
                ))}
              </View>
            )}
          </View>

          {/* 底部业务闭环动作 */}
          <View className="gap-2.5">
            {isApplicant && (req.auditStatus === 'DRAFT' || req.auditStatus === 'REJECTED' || req.auditStatus === 'WITHDRAWN') ? (
              <View className="flex-row gap-3">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isOffline}
                  onPress={() => router.push(`/finance/requests?editId=${req.id}` as Href)}
                >
                  编辑修改
                </Button>
                <Button
                  className="flex-1"
                  disabled={isOffline || submitMutation.isPending}
                  onPress={() => setSubmitOpen(true)}
                >
                  提交审批
                </Button>
              </View>
            ) : null}

            {isApplicant && req.auditStatus === 'PENDING' ? (
              <Button
                variant="outline"
                disabled={isOffline || withdrawMutation.isPending}
                onPress={() => setWithdrawOpen(true)}
              >
                撤回审批申请
              </Button>
            ) : null}

            {canCashier && req.auditStatus === 'APPROVED' && req.payStatus !== 'PAID' ? (
              <View className="flex-row gap-3">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isOffline || returnMutation.isPending}
                  onPress={() => {
                    setReturnReason('');
                    setReturnOpen(true);
                  }}
                >
                  退回修改
                </Button>
                <Button
                  className="flex-1"
                  disabled={isOffline}
                  onPress={() => router.push(`/finance/cashier?requestId=${req.id}` as Href)}
                >
                  登记实付
                </Button>
              </View>
            ) : null}

            {Number(req.paidAmount) > Number(req.invoicedAmount) && req.invoiceStatus !== 'NOT_REQUIRED' ? (
              <Button
                variant="secondary"
                disabled={isOffline || chaseMutation.isPending}
                loading={chaseMutation.isPending}
                onPress={() => chaseMutation.mutate()}
              >
                催促回票
              </Button>
            ) : null}
          </View>
        </View>
      )}

      {/* 弹窗确认 */}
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
      >
        <View className="gap-4 pb-4">
          <Text variant="body-sm" tone="secondary">
            红冲将生成一笔负向冲销流水，并原子回滚资金账户余额与申请单已付金额。
          </Text>
          <Input
            value={reverseReason}
            onChangeText={setReverseReason}
            placeholder="请填写红冲原因（必填）"
            multiline
          />
          <View className="flex-row gap-3">
            <Button variant="outline" className="flex-1" onPress={() => setReverseTargetId(null)}>
              取消
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              loading={reverseMutation.isPending}
              onPress={() => {
                if (!reverseReason.trim()) {
                  toast.warning('请填写原因', '红冲原因不能为空');
                  return;
                }
                if (reverseTargetId) {
                  reverseMutation.mutate({ recordId: reverseTargetId, reason: reverseReason.trim() });
                }
              }}
            >
              确认红冲
            </Button>
          </View>
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={returnOpen}
        title="出纳退回申请"
        onClose={() => setReturnOpen(false)}
      >
        <View className="gap-4 pb-4">
          <Text variant="body-sm" tone="secondary">
            退回后单据将恢复为驳回状态，由申请人修改后重新提交审批。
          </Text>
          <Input
            value={returnReason}
            onChangeText={setReturnReason}
            placeholder="请填写退回原因（必填）"
            multiline
          />
          <View className="flex-row gap-3">
            <Button variant="outline" className="flex-1" onPress={() => setReturnOpen(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              loading={returnMutation.isPending}
              onPress={() => {
                if (!returnReason.trim()) {
                  toast.warning('请填写原因', '退回原因不能为空');
                  return;
                }
                returnMutation.mutate(returnReason.trim());
              }}
            >
              确认退回
            </Button>
          </View>
        </View>
      </BottomSheetModal>
    </ScreenScaffold>
  );
}

function InfoRow({
  label,
  value,
  tabular = false,
}: {
  label: string;
  value: string;
  tabular?: boolean;
}) {
  return (
    <View className="flex-row items-start justify-between gap-4">
      <Text variant="body-sm" tone="secondary">
        {label}
      </Text>
      <Text variant="body-sm" tabular={tabular} className="flex-1 text-right font-medium">
        {value}
      </Text>
    </View>
  );
}
