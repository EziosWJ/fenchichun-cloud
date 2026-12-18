import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Wallet } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, SegmentedControl, type SegmentedOption, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DateField,
  FilterBar,
  FormField,
  GroupedList,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SearchableSelect,
  type FilterChipOption,
  type SelectOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ConfirmDialog, OfflineBanner, toast } from '@/components/feedback';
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
import type { PaymentMethod, PaymentRecord, PaymentRequest } from '@/features/finance/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { hasPermission } from '@/services/permissions';
import { useAuthStore } from '@/stores/auth';

type CashierTab = 'queue' | 'records';
type BookkeepingFilter = 'ALL' | 'UNCONFIRMED' | 'CONFIRMED';

const TAB_OPTIONS: SegmentedOption<CashierTab>[] = [
  { value: 'queue', label: '待付队列' },
  { value: 'records', label: '实付流水' },
];

const PAYMENT_METHOD_OPTIONS: SegmentedOption<PaymentMethod>[] = [
  { value: 'BANK_TRANSFER', label: '银行转账' },
  { value: 'CASH', label: '现金支付' },
  { value: 'ACCEPTANCE_BILL', label: '承兑汇票' },
];

const BOOKKEEPING_FILTERS: readonly FilterChipOption<BookkeepingFilter>[] = [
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

  const params = useLocalSearchParams<{
    tab?: string;
    requestId?: string;
    companyId?: string;
    currentMonth?: string;
  }>();
  const companyId = Number(params.companyId) || undefined;
  const currentMonth = params.currentMonth === '1';
  const canCashier = hasPermission(permissions, ['finance:cashier']);
  const canBookkeep = hasPermission(permissions, ['finance:bookkeeping']);

  const [tab, setTab] = useState<CashierTab>(params.tab === 'records' ? 'records' : 'queue');
  const [bkFilter, setBkFilter] = useState<BookkeepingFilter>('ALL');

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

  const remainingToPay = activeReq
    ? Math.max(0, Number(activeReq.amount) - Number(activeReq.paidAmount))
    : 0;

  const amount = customAmount ?? (activeReq ? remainingToPay.toFixed(2) : '');

  const queueQuery = useInfiniteQuery({
    queryKey: ['app-cashier-queue', companyId],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => fetchCashierQueue(pageParam, companyId),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    enabled: tab === 'queue',
  });

  const recordsQuery = useInfiniteQuery({
    queryKey: ['app-payment-records', bkFilter, companyId, currentMonth],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchPaymentRecords({
        page: pageParam,
        companyId,
        currentMonth,
        pageSize: 20,
        bookkeepingStatus: bkFilter === 'ALL' ? undefined : bkFilter,
      }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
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

  const closePaySheet = () => {
    setManualActiveReq(null);
    setPresetDismissed(true);
    setCustomAmount(null);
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
      closePaySheet();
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

  const queueItems = useMemo(
    () => queueQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [queueQuery.data],
  );
  const queueTotal = queueQuery.data?.pages[0]?.total ?? 0;

  const recordsItems = useMemo(
    () => recordsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [recordsQuery.data],
  );
  const recordsTotal = recordsQuery.data?.pages[0]?.total ?? 0;

  const reversedIds = useMemo(() => {
    const set = new Set<number>();
    for (const r of recordsItems) {
      if (r.recordType === 'REVERSAL' && r.reversalOfId) {
        set.add(r.reversalOfId);
      }
    }
    return set;
  }, [recordsItems]);

  const openPaySheetFor = (req: PaymentRequest) => {
    setManualActiveReq(req);
    setCustomAmount(Math.max(0, Number(req.amount) - Number(req.paidAmount)).toFixed(2));
    setAccountId(undefined);
    setMethod('BANK_TRANSFER');
    setBillNo('');
    setMaturityDate('');
    setRemark('');
  };

  const renderQueueRow = ({ item: req }: { item: PaymentRequest }) => {
    const paidNum = Number(req.paidAmount);
    const metaParts = [
      req.requestNo,
      paidNum > 0 ? `已付 ¥${fmtMoney(req.paidAmount)}` : undefined,
      `${req.payeeBankSnapshot || '-'} / ${req.payeeAccountSnapshot || '-'}`,
    ].filter(Boolean);

    return (
      <RecordRow
        icon={Wallet}
        iconColor={colors.moduleFinance}
        title={req.payeeNameSnapshot}
        badge={
          paidNum > 0
            ? { label: '部分已付', tone: 'warning' }
            : { label: '待付款', tone: 'info' }
        }
        primaryValue={`¥ ${fmtMoney(req.amount)}`}
        subtitle={req.purpose}
        meta={metaParts.join(' · ')}
        footer={
          canCashier ? (
            <View className="flex-row gap-2 pt-1">
              <Button
                size="sm"
                variant="tonal"
                className="min-h-[38px] flex-1 rounded-full"
                textClassName="text-danger-foreground"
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
                variant="primary"
                className="min-h-[38px] flex-1 rounded-full"
                disabled={isOffline}
                onPress={() => openPaySheetFor(req)}
              >
                登记实付
              </Button>
            </View>
          ) : undefined
        }
        onPress={() => router.push(`/finance/requests/${req.id}` as Href)}
      />
    );
  };

  const renderRecordRow = ({ item: rec }: { item: PaymentRecord }) => {
    const isReversal = rec.recordType === 'REVERSAL';
    const isReversed = reversedIds.has(rec.id);
    const bkMeta = BOOKKEEPING_STATUS_META[rec.bookkeepingStatus] ?? {
      label: rec.bookkeepingStatus,
      tone: 'neutral' as const,
    };
    const metaParts = [
      rec.requestNo || `#${rec.requestId}`,
      !isReversal ? PAYMENT_METHOD_LABELS[rec.paymentMethod] ?? rec.paymentMethod : undefined,
      rec.bankAccountName || `账户 #${rec.bankAccountId}`,
    ].filter(Boolean);

    const showActions =
      canBookkeep && !isReversal && (rec.bookkeepingStatus === 'UNCONFIRMED' || !isReversed);

    return (
      <RecordRow
        icon={CreditCard}
        iconColor={isReversal ? colors.warning : colors.moduleFinance}
        title={rec.payeeName || `申请单 #${rec.requestId}`}
        badge={isReversal ? { label: '红冲冲销', tone: 'warning' } : bkMeta}
        alertBadge={isReversed ? { label: '已被红冲', tone: 'danger' } : undefined}
        primaryValue={`¥ ${fmtMoney(rec.amount)}`}
        primaryValueTone={isReversal ? 'danger' : 'default'}
        meta={metaParts.join(' · ')}
        metaRight={rec.payDate}
        footer={
          showActions ? (
            <View className="flex-row gap-2 pt-1">
              {rec.bookkeepingStatus === 'UNCONFIRMED' ? (
                <Button
                  size="sm"
                  variant="tonal"
                  className="min-h-[38px] flex-1 rounded-full"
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
                  className="min-h-[38px] flex-1 rounded-full"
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
          ) : undefined
        }
        onPress={() => router.push(`/finance/requests/${rec.requestId}` as Href)}
      />
    );
  };

  return (
    <ScreenScaffold
      branded
      scroll={false}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="出纳与实付流水"
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className={tab === 'records' ? 'gap-1.5 pb-0.5' : 'pb-2.5'}>
          <SegmentedControl variant="navy" options={TAB_OPTIONS} value={tab} onChange={setTab} />
          {tab === 'records' ? (
            <FilterBar
              tone="navy"
              options={BOOKKEEPING_FILTERS}
              value={bkFilter}
              onChange={setBkFilter}
            />
          ) : null}
        </View>
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {tab === 'queue' ? (
        <GroupedList
          data={queueItems}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderQueueRow}
          loading={queueQuery.isLoading}
          error={
            queueQuery.isError
              ? queueQuery.error instanceof Error
                ? queueQuery.error.message
                : '请稍后重试'
              : null
          }
          onRetry={() => void queueQuery.refetch()}
          refreshing={queueQuery.isRefetching && !queueQuery.isFetchingNextPage}
          onRefresh={() => void queueQuery.refetch()}
          hasNextPage={queueQuery.hasNextPage}
          fetchingNextPage={queueQuery.isFetchingNextPage}
          onEndReached={() => void queueQuery.fetchNextPage()}
          total={queueTotal}
          unit="笔"
          emptyTitle="暂无待付款单"
        />
      ) : (
        <GroupedList
          data={recordsItems}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderRecordRow}
          loading={recordsQuery.isLoading}
          error={
            recordsQuery.isError
              ? recordsQuery.error instanceof Error
                ? recordsQuery.error.message
                : '请稍后重试'
              : null
          }
          onRetry={() => void recordsQuery.refetch()}
          refreshing={recordsQuery.isRefetching && !recordsQuery.isFetchingNextPage}
          onRefresh={() => void recordsQuery.refetch()}
          hasNextPage={recordsQuery.hasNextPage}
          fetchingNextPage={recordsQuery.isFetchingNextPage}
          onEndReached={() => void recordsQuery.fetchNextPage()}
          total={recordsTotal}
          unit="笔"
          emptyTitle="暂无实付流水"
          emptyActionLabel={bkFilter !== 'ALL' ? '查看全部' : undefined}
          onEmptyAction={bkFilter !== 'ALL' ? () => setBkFilter('ALL') : undefined}
        />
      )}

      {/* 实付登记抽屉 */}
      <BottomSheetModal
        visible={Boolean(activeReq)}
        title="登记实付"
        subtitle={
          activeReq
            ? `${activeReq.payeeNameSnapshot} · 待付 ¥${fmtMoney(remainingToPay)}`
            : undefined
        }
        onClose={() => {
          if (!payMutation.isPending) closePaySheet();
        }}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={payMutation.isPending}
              onPress={closePaySheet}
            />
            <Button
              label="确认实付"
              variant="primary"
              size="sm"
              className="flex-[1.5] rounded-full"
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
            />
          </View>
        }
      >
        {activeReq ? (
          <View className="gap-4 pb-2">
            <View className="gap-1 rounded-xl bg-surface-secondary px-3.5 py-2.5">
              <Text variant="caption" tone="secondary" tabular>
                {activeReq.requestNo} · 收款账户：{activeReq.payeeBankSnapshot || '-'} /{' '}
                {activeReq.payeeAccountSnapshot || '-'}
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

            <FormField label="实付金额（元）" required>
              <Input
                value={amount}
                onChangeText={setCustomAmount}
                keyboardType="decimal-pad"
                placeholder="0.00"
              />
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
              <Input
                value={remark}
                onChangeText={setRemark}
                placeholder="网银流水号或回单说明（选填）"
              />
            </FormField>
          </View>
        ) : null}
      </BottomSheetModal>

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
        onClose={() => {
          if (!reverseMutation.isPending) setReverseTargetId(null);
        }}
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
            红冲将生成一笔负向冲销流水，并原子回滚资金账户余额与申请单已付金额。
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
        visible={returnTarget !== null}
        title="出纳退回申请"
        onClose={() => {
          if (!returnMutation.isPending) setReturnTarget(null);
        }}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={returnMutation.isPending}
              onPress={() => setReturnTarget(null)}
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
                if (returnTarget) {
                  returnMutation.mutate({ id: returnTarget.id, reason: returnReason.trim() });
                }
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
