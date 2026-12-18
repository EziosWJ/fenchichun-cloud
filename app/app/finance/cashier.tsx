import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, SegmentedControl, type SegmentedOption, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DateField,
  FormField,
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
  type SelectOption,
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
import {
  cashierReturnRequest,
  confirmBookkeeping,
  fetchBankAccounts,
  fetchCashierQueue,
  fetchPaymentRecords,
  fetchPaymentRequestDetail,
  reversePaymentRecord,
  submitCashierPayment,
} from '@/features/finance/api';
import {
  BOOKKEEPING_STATUS_META,
  fmtMoney,
  PAYMENT_METHOD_LABELS,
} from '@/features/finance/format';
import type { PaymentMethod, PaymentRequest } from '@/features/finance/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { hasPermission } from '@/services/permissions';
import { useAuthStore } from '@/stores/auth';

type CashierTab = 'queue' | 'records';

const TAB_OPTIONS: SegmentedOption<CashierTab>[] = [
  { value: 'queue', label: '待付队列' },
  { value: 'records', label: '实付流水' },
];

const PAYMENT_METHOD_OPTIONS: SegmentedOption<PaymentMethod>[] = [
  { value: 'BANK_TRANSFER', label: '银行转账' },
  { value: 'CASH', label: '现金支付' },
  { value: 'ACCEPTANCE_BILL', label: '承兑汇票' },
];

const BOOKKEEPING_FILTERS: SegmentedOption<string>[] = [
  { value: 'ALL', label: '全部' },
  { value: 'UNCONFIRMED', label: '待记账' },
  { value: 'CONFIRMED', label: '已记账' },
];

export default function FinanceCashierScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();

  const permissions = useAuthStore((s) => s.permissions);

  const params = useLocalSearchParams<{ tab?: string; requestId?: string; companyId?:string; currentMonth?:string }>();
  const companyId=Number(params.companyId)||undefined;
  const currentMonth=params.currentMonth==='1';
  const canCashier =
    hasPermission(permissions, ['finance:cashier']);
  const canBookkeep =
    hasPermission(permissions, ['finance:bookkeeping']);

  const [tab, setTab] = useState<CashierTab>(
    params.tab === 'records' ? 'records' : 'queue',
  );
  const [queuePage, setQueuePage] = useState(1);
  const [recordsPage, setRecordsPage] = useState(1);
  const [bkFilter, setBkFilter] = useState<string>('ALL');

  const [manualActiveReq, setManualActiveReq] = useState<PaymentRequest | null>(null);
  const [presetDismissed, setPresetDismissed] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('BANK_TRANSFER');
  const [accountId, setAccountId] = useState<number>();
  const [customAmount, setCustomAmount] = useState<string | null>(null);
  const [billNo, setBillNo] = useState('');
  const [maturityDate, setMaturityDate] = useState('');
  const [remark, setRemark] = useState('');

  const [returnTarget, setReturnTarget] = useState<PaymentRequest | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [bookkeepTargetId, setBookkeepTargetId] = useState<number | null>(null);
  const [reverseTargetId, setReverseTargetId] = useState<number | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const presetRequestId = params.requestId ? Number(params.requestId) : 0;
  const presetReqQuery = useQuery({
    queryKey: ['app-cashier-preset-req', presetRequestId],
    queryFn: () => fetchPaymentRequestDetail(presetRequestId),
    enabled: presetRequestId > 0 && canCashier && !manualActiveReq && !presetDismissed,
  });

  const activeReq =
    manualActiveReq ??
    (!presetDismissed &&
    presetReqQuery.data &&
    presetReqQuery.data.auditStatus === 'APPROVED' &&
    presetReqQuery.data.payStatus !== 'PAID'
      ? presetReqQuery.data
      : null);

  const amount =
    customAmount ??
    (activeReq
      ? Math.max(0, Number(activeReq.amount) - Number(activeReq.paidAmount)).toFixed(2)
      : '');

  const queueQuery = useQuery({
    queryKey: ['app-cashier-queue', queuePage,companyId],
    queryFn: () => fetchCashierQueue(queuePage,companyId),
    enabled: tab === 'queue',
  });

  const recordsQuery = useQuery({
    queryKey: ['app-payment-records', recordsPage, bkFilter,companyId,currentMonth],
    queryFn: () =>
      fetchPaymentRecords({
        page: recordsPage,companyId,currentMonth,
        pageSize: 20,
        bookkeepingStatus: bkFilter === 'ALL' ? undefined : bkFilter,
      }),
    enabled: tab === 'records',
  });

  const accountsQuery = useQuery({
    queryKey: ['app-bank-accounts', activeReq?.companyId],
    queryFn: () => fetchBankAccounts(activeReq?.companyId),
    enabled: Boolean(activeReq),
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['app-cashier-queue'] });
    void qc.invalidateQueries({ queryKey: ['app-payment-records'] });
    void qc.invalidateQueries({ queryKey: ['app-fin-requests'] });
    void qc.invalidateQueries({ queryKey: ['app-fin-request-detail'] });
    void qc.invalidateQueries({ queryKey: ['app-finance-dashboard'] });
  };

  const payMutation = useMutation({
    mutationFn: () =>
      submitCashierPayment({
        requestId: activeReq!.id,
        bankAccountId: accountId!,
        paymentMethod: method,
        amount: amount.trim(),
        payDate: new Date().toISOString().slice(0, 10),
        billNo: billNo.trim() || undefined,
        maturityDate: maturityDate.trim() || undefined,
        remark: remark.trim() || undefined,
      }),
    onSuccess: (res) => {
      if (res.balanceWarning) {
        toast.warning('实付已登记（余额预警）', '账户当前余额已不足，请注意资金调度');
      } else {
        toast.success('实付已登记', '实付流水已入账并自动扣减余额');
      }
      setManualActiveReq(null);
      setPresetDismissed(true);
      setCustomAmount(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error('登记失败', err.message),
  });

  const returnMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => cashierReturnRequest(id, reason),
    onSuccess: () => {
      setReturnTarget(null);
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

  const filteredAccounts = useMemo(
    () =>
      (accountsQuery.data ?? []).filter((a) => {
        if (method === 'ACCEPTANCE_BILL') return a.accountType === 'ACCEPTANCE_BILL';
        if (method === 'CASH') return a.accountType === 'CASH';
        return a.accountType === 'BANK_CURRENT';
      }),
    [accountsQuery.data, method],
  );

  const accountOptions = useMemo<SelectOption<number>[]>(
    () =>
      filteredAccounts.map((acc) => ({
        value: acc.id,
        label: acc.accountName,
        subtitle: `当前余额 ¥${fmtMoney(acc.currentBalance)}`,
        keywords: [acc.accountName, acc.accountType],
      })),
    [filteredAccounts],
  );

  const reversedIds = useMemo(() => {
    const set = new Set<number>();
    for (const r of recordsQuery.data?.items ?? []) {
      if (r.recordType === 'REVERSAL' && r.reversalOfId) {
        set.add(r.reversalOfId);
      }
    }
    return set;
  }, [recordsQuery.data?.items]);

  return (
    <ScreenScaffold
      scroll
      refreshing={
        !activeReq && (tab === 'queue' ? queueQuery.isRefetching : recordsQuery.isRefetching)
      }
      onRefresh={() => {
        if (activeReq) return;
        if (tab === 'queue') void queueQuery.refetch();
        else void recordsQuery.refetch();
      }}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="出纳与实付流水"
        subtitle="出纳登记实付、退回修改，财务确认记账与红冲"
        onBack={() => safeBack(router)}
      />

      {!activeReq ? (
        <SegmentedControl
          variant="brand"
          options={TAB_OPTIONS}
          value={tab}
          onChange={setTab}
          className="mb-4"
        />
      ) : null}

      {activeReq ? (
        <View className="gap-4 pb-6">
          <View className="gap-1 rounded-2xl border border-border bg-surface p-4">
            <Text variant="body-strong">{activeReq.payeeNameSnapshot}</Text>
            <Text variant="caption" tone="secondary" tabular>
              {activeReq.requestNo} · 待付 ¥
              {fmtMoney(Math.max(0, Number(activeReq.amount) - Number(activeReq.paidAmount)))}
            </Text>
            <Text variant="caption" tone="secondary" tabular>
              收款账户：{activeReq.payeeBankSnapshot || '-'} / {activeReq.payeeAccountSnapshot || '-'}
            </Text>
          </View>

          <FormField label="付款方式" required>
            <SegmentedControl
              variant="brand"
              options={PAYMENT_METHOD_OPTIONS}
              value={method}
              onChange={(nextMethod) => {
                setMethod(nextMethod);
                setAccountId(undefined);
              }}
            />
          </FormField>

          <FormField label="付款账户" required>
            <SearchableSelect
              title="选择付款账户"
              placeholder="请选择付款账户"
              searchPlaceholder="搜索账户名称..."
              options={accountOptions}
              value={accountId}
              loading={accountsQuery.isLoading}
              emptyText="当前付款方式下暂无可用账户"
              onChange={(val) => setAccountId(val)}
            />
          </FormField>

          <FormField label="实付金额 (元)" required>
            <Input value={amount} onChangeText={setCustomAmount} keyboardType="decimal-pad" />
          </FormField>

          {method === 'ACCEPTANCE_BILL' ? (
            <>
              <FormField label="票据号" required>
                <Input value={billNo} onChangeText={setBillNo} placeholder="输入银行承兑汇票号" />
              </FormField>
              <FormField label="票据到期日" required>
                <DateField
                  title="选择票据到期日"
                  value={maturityDate}
                  onChange={setMaturityDate}
                  placeholder="请选择票据到期日"
                  clearable
                />
              </FormField>
            </>
          ) : null}

          <FormField label="回单编号 / 备注">
            <Input value={remark} onChangeText={setRemark} placeholder="可填写网银流水号或回单说明" />
          </FormField>

          <View className="flex-row gap-3">
            <Button
              variant="outline"
              className="flex-1"
              onPress={() => {
                setManualActiveReq(null);
                setPresetDismissed(true);
                setCustomAmount(null);
              }}
            >
              取消
            </Button>
            <Button
              className="flex-1"
              disabled={isOffline || payMutation.isPending}
              loading={payMutation.isPending}
              onPress={() => {
                if (!accountId || !amount.trim()) {
                  toast.warning('请补全信息', '请选择付款账户并填写实付金额');
                  return;
                }
                if (method === 'ACCEPTANCE_BILL' && (!billNo.trim() || !maturityDate.trim())) {
                  toast.warning('请补全票据信息', '承兑汇票支付需填写票据号与到期日');
                  return;
                }
                payMutation.mutate();
              }}
            >
              确认实付
            </Button>
          </View>
        </View>
      ) : tab === 'queue' ? (
        queueQuery.isLoading ? (
          <LoadingState message="正在加载待付队列..." />
        ) : queueQuery.isError ? (
          <ErrorState
            title="加载失败"
            message={queueQuery.error instanceof Error ? queueQuery.error.message : '请稍后重试'}
            onRetry={() => void queueQuery.refetch()}
          />
        ) : (queueQuery.data?.items ?? []).length === 0 ? (
          <EmptyState title="暂无待付款单" description="当前没有审批通过待出纳处理的单据。" />
        ) : (
          <View className="gap-4 pb-6">
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {(queueQuery.data?.items ?? []).map((req, idx) => (
                <React.Fragment key={req.id}>
                  {idx > 0 ? <Separator /> : null}
                  <View className="gap-2.5 p-4">
                    <Pressable
                      onPress={() => router.push(`/finance/requests/${req.id}` as Href)}
                      accessibilityRole="button"
                      className="gap-1 active:opacity-80"
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text variant="body-strong" className="flex-1" numberOfLines={1}>
                          {req.payeeNameSnapshot}
                        </Text>
                        <View className="flex-row items-center gap-1.5">
                          <Text variant="title-sm" tabular>
                            ¥ {fmtMoney(req.amount)}
                          </Text>
                          <ChevronRight size={16} color={colors.foregroundTertiary} />
                        </View>
                      </View>
                      <Text variant="caption" tone="secondary">
                        {req.requestNo} · 已付 ¥{fmtMoney(req.paidAmount)} · {req.purpose}
                      </Text>
                      <Text variant="caption" tone="secondary" tabular>
                        收款账户：{req.payeeBankSnapshot || '-'} / {req.payeeAccountSnapshot || '-'}
                      </Text>
                    </Pressable>
                    {canCashier ? (
                      <View className="flex-row gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          disabled={isOffline}
                          onPress={() => {
                            setReturnTarget(req);
                            setReturnReason('');
                          }}
                        >
                          退回修改
                        </Button>
                        <Button
                          size="sm"
                          className="flex-1"
                          disabled={isOffline}
                          onPress={() => {
                            setManualActiveReq(req);
                            setCustomAmount(
                              Math.max(0, Number(req.amount) - Number(req.paidAmount)).toFixed(2),
                            );
                            setAccountId(undefined);
                            setMethod('BANK_TRANSFER');
                            setBillNo('');
                            setMaturityDate('');
                            setRemark('');
                          }}
                        >
                          登记实付
                        </Button>
                      </View>
                    ) : null}
                  </View>
                </React.Fragment>
              ))}
            </View>

            {(queueQuery.data?.total ?? 0) > 20 ? (
              <View className="flex-row items-center justify-between">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={queuePage <= 1}
                  onPress={() => setQueuePage((p) => Math.max(1, p - 1))}
                >
                  上一页
                </Button>
                <Text variant="caption" tone="secondary" tabular>
                  第 {queuePage} 页 · 共 {Math.max(1, Math.ceil((queueQuery.data?.total ?? 0) / 20))} 页
                </Text>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={queuePage * 20 >= (queueQuery.data?.total ?? 0)}
                  onPress={() => setQueuePage((p) => p + 1)}
                >
                  下一页
                </Button>
              </View>
            ) : null}
          </View>
        )
      ) : (
        <View className="gap-4 pb-6">
          <SegmentedControl
            variant="surface"
            options={BOOKKEEPING_FILTERS}
            value={bkFilter}
            onChange={(v) => {
              setBkFilter(v);
              setRecordsPage(1);
            }}
          />

          {recordsQuery.isLoading ? (
            <LoadingState message="正在加载实付流水..." />
          ) : recordsQuery.isError ? (
            <ErrorState
              title="加载失败"
              message={recordsQuery.error instanceof Error ? recordsQuery.error.message : '请稍后重试'}
              onRetry={() => void recordsQuery.refetch()}
            />
          ) : (recordsQuery.data?.items ?? []).length === 0 ? (
            <EmptyState title="暂无实付流水" description="当前筛选条件下没有实付记录。" />
          ) : (
            <>
              <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                {(recordsQuery.data?.items ?? []).map((rec, idx) => {
                  const isReversal = rec.recordType === 'REVERSAL';
                  const isReversed = reversedIds.has(rec.id);
                  const bkMeta = BOOKKEEPING_STATUS_META[rec.bookkeepingStatus] ?? {
                    label: rec.bookkeepingStatus,
                    tone: 'neutral' as const,
                  };
                  return (
                    <React.Fragment key={rec.id}>
                      {idx > 0 ? <Separator /> : null}
                      <View className="gap-2 p-4">
                        <Pressable
                          onPress={() => router.push(`/finance/requests/${rec.requestId}` as Href)}
                          accessibilityRole="button"
                          className="gap-1.5 active:opacity-80"
                        >
                          <View className="flex-row items-center justify-between gap-2">
                            <Text variant="body-strong" className="flex-1" numberOfLines={1}>
                              {rec.payeeName || `申请单 #${rec.requestId}`}
                            </Text>
                            <View className="flex-row items-center gap-1.5">
                              <Text
                                variant="title-sm"
                                tabular
                                tone={isReversal ? 'danger' : 'default'}
                              >
                                ¥ {fmtMoney(rec.amount)}
                              </Text>
                              <ChevronRight size={16} color={colors.foregroundTertiary} />
                            </View>
                          </View>

                          <View className="flex-row flex-wrap items-center gap-1.5">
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

                          <Text variant="caption" tone="secondary" tabular>
                            {rec.requestNo || `#${rec.requestId}`} · {rec.bankAccountName || `账户 #${rec.bankAccountId}`} · {rec.payDate}
                          </Text>
                        </Pressable>

                        {canBookkeep && !isReversal ? (
                          <View className="flex-row gap-2 pt-1">
                            {rec.bookkeepingStatus === 'UNCONFIRMED' ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                className="flex-1"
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
                                className="flex-1"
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

              {(recordsQuery.data?.total ?? 0) > 20 ? (
                <View className="flex-row items-center justify-between">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={recordsPage <= 1}
                    onPress={() => setRecordsPage((p) => Math.max(1, p - 1))}
                  >
                    上一页
                  </Button>
                  <Text variant="caption" tone="secondary" tabular>
                    第 {recordsPage} 页 · 共 {Math.max(1, Math.ceil((recordsQuery.data?.total ?? 0) / 20))} 页
                  </Text>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={recordsPage * 20 >= (recordsQuery.data?.total ?? 0)}
                    onPress={() => setRecordsPage((p) => p + 1)}
                  >
                    下一页
                  </Button>
                </View>
              ) : null}
            </>
          )}
        </View>
      )}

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
        visible={returnTarget !== null}
        title="出纳退回申请"
        onClose={() => setReturnTarget(null)}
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
            <Button variant="outline" className="flex-1" onPress={() => setReturnTarget(null)}>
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
                if (returnTarget) {
                  returnMutation.mutate({ id: returnTarget.id, reason: returnReason.trim() });
                }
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
