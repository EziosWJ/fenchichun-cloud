import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, HardDriveDownload, ReceiptText } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Separator, Text } from '@/components/ui';
import {
  Cascader,
  FilterBar,
  FilterOptionGroup,
  FilterSheet,
  FloatingActionButton,
  FloatingActionDock,
  FormInputRow,
  FormRow,
  FormSection,
  GroupedList,
  HeroFormStage,
  PageHeader,
  ProgressBar,
  RecordRow,
  resolveDrawerFilterLabel,
  ScreenScaffold,
  SearchableSelect,
  SearchBar,
  SectionCard,
  type CascaderOption,
  type FilterChipOption,
  type OverflowAction,
  type SelectOption,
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
  chaseRequestInvoice,
  createPaymentRequest,
  fetchCompanies,
  fetchContracts,
  fetchExpenseTypes,
  fetchParties,
  fetchPartyBankAccounts,
  fetchPaymentRequestDetail,
  fetchPaymentRequests,
  updatePaymentRequest,
} from '@/features/finance/api';
import { summarizePaymentRequestStatus } from '@/features/finance/display';
import { fmtMoney } from '@/features/finance/format';
import type { PaymentRequest } from '@/features/finance/types';
import { useFormErrorScroll } from '@/hooks/useFormErrorScroll';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useAuthStore } from '@/stores/auth';
import { draftRepository } from '@/services/storage';
import { generateIdempotencyKey } from '@/services/api';

type LocalPayment = Partial<PaymentRequest> & { partyBankAccountId?: number; localId: string };
type FilterChipKey = 'ALL' | 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'UNPAID' | 'UNBILLED';

const PRIMARY_TABS: readonly FilterChipOption<FilterChipKey>[] = [
  { value: 'ALL', label: '全部' },
  { value: 'PENDING', label: '审批中' },
  { value: 'UNPAID', label: '待付款' },
  { value: 'UNBILLED', label: '欠票' },
];

const ALL_FILTER_OPTIONS: readonly FilterChipOption<FilterChipKey>[] = [
  { value: 'ALL', label: '全部' },
  { value: 'PENDING', label: '审批中' },
  { value: 'APPROVED', label: '已通过' },
  { value: 'REJECTED', label: '已驳回' },
  { value: 'DRAFT', label: '草稿' },
  { value: 'UNPAID', label: '待付款' },
  { value: 'UNBILLED', label: '欠票' },
];

const PRIMARY_TAB_VALUES = new Set<FilterChipKey>(PRIMARY_TABS.map((t) => t.value));
const PAGE_SIZE = 20;

export default function FinanceRequestsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{
    local?: string;
    keyword?: string;
    editId?: string;
    mine?: string;
    draft?: string;
    new?: string;
  }>();

  const editIdParam = params.editId ? Number(params.editId) : 0;
  const [creating, setCreating] = useState(editIdParam > 0 || params.new === '1');
  const [editingId, setEditingId] = useState<number>(editIdParam > 0 ? editIdParam : 0);

  const [keywordInput, setKeywordInput] = useState<string | null>(null);
  const keyword = keywordInput ?? params.keyword ?? '';
  const [filterChip, setFilterChip] = useState<FilterChipKey>(params.draft === '1' ? 'DRAFT' : 'ALL');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const { user, serverUrl } = useAuthStore();
  const local = useQuery({
    queryKey: ['payment-local', serverUrl, user?.id, params.local],
    networkMode: 'always',
    enabled: !!user && !!params.local && creating && !editingId,
    gcTime: 0,
    queryFn: async () => {
      const rows = await draftRepository.listByDomain({ serverUrl, userId: user!.id }, 'payment');
      const draft = rows.find((r) => r.id === params.local);
      if (!draft) throw new Error('本机草稿不存在');
      return { ...JSON.parse(draft.payloadJson), localId: draft.id } as LocalPayment;
    },
  });
  const editDetailQuery = useQuery({
    queryKey: ['app-fin-request-edit', editingId],
    queryFn: () => fetchPaymentRequestDetail(editingId),
    enabled: creating && editingId > 0,
  });

  const baseFilterParams = useMemo(() => {
    const base: {
      keyword?: string;
      auditStatus?: string;
      payStatus?: string;
      invoiceStatus?: string;
      mine: boolean;
    } = { keyword, mine: params.mine === '1' || params.draft === '1' };
    if (filterChip === 'DRAFT') base.auditStatus = 'DRAFT';
    else if (filterChip === 'PENDING') base.auditStatus = 'PENDING';
    else if (filterChip === 'APPROVED') base.auditStatus = 'APPROVED';
    else if (filterChip === 'REJECTED') base.auditStatus = 'REJECTED';
    else if (filterChip === 'UNPAID') {
      base.auditStatus = 'APPROVED';
      base.payStatus = 'UNPAID';
    } else if (filterChip === 'UNBILLED') {
      base.invoiceStatus = 'UNINVOICED';
    }
    return base;
  }, [keyword, filterChip, params.mine, params.draft]);

  const reqsQuery = useInfiniteQuery({
    queryKey: ['app-fin-requests', baseFilterParams],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchPaymentRequests({ ...baseFilterParams, page: pageParam, pageSize: PAGE_SIZE }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + p.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    enabled: !creating,
  });

  const chaseMutation = useMutation({
    mutationFn: (id: number) => chaseRequestInvoice(id),
    onSuccess: () => toast.success('已提醒', '已推送催票通知'),
    onError: (err: Error) => toast.error('操作失败', err.message),
  });

  const closeForm = useCallback(() => {
    setCreating(false);
    if (params.local) router.setParams({ local: '' });
    setEditingId(0);
  }, [params.local, router]);

  if (creating) {
    if (params.local && !editingId && !local.data) {
      return (
        <ScreenScaffold
          branded
          scroll
          maxWidth="form"
          header={<PageHeader variant="sticky" tone="navy" title="发起付款申请" onBack={closeForm} />}
          banner={isOffline ? <OfflineBanner /> : null}
        >
          {local.error ? <ErrorState message={local.error.message} /> : <LoadingState />}
        </ScreenScaffold>
      );
    }

    if (editingId > 0 && editDetailQuery.isLoading) {
      return (
        <ScreenScaffold
          branded
          scroll
          maxWidth="form"
          header={<PageHeader variant="sticky" tone="navy" title="编辑付款申请" onBack={closeForm} />}
          banner={isOffline ? <OfflineBanner /> : null}
        >
          <LoadingState message="正在加载单据内容..." />
        </ScreenScaffold>
      );
    }

    if (editingId > 0 && editDetailQuery.isError) {
      return (
        <ScreenScaffold
          branded
          scroll
          maxWidth="form"
          header={<PageHeader variant="sticky" tone="navy" title="编辑付款申请" onBack={closeForm} />}
          banner={isOffline ? <OfflineBanner /> : null}
        >
          <ErrorState
            title="加载单据失败"
            message={
              editDetailQuery.error instanceof Error ? editDetailQuery.error.message : '请稍后重试'
            }
            onRetry={() => void editDetailQuery.refetch()}
          />
        </ScreenScaffold>
      );
    }

    return (
      <PaymentRequestFormView
        key={editingId > 0 ? `edit-${editingId}-${editDetailQuery.data?.id ?? 0}` : 'new'}
        editingId={editingId}
        initialData={editingId > 0 ? editDetailQuery.data : local.data}
        isOffline={isOffline}
        onClose={closeForm}
        onSaved={(savedId) => {
          closeForm();
          void qc.invalidateQueries({ queryKey: ['app-fin-requests'] });
          void qc.invalidateQueries({ queryKey: ['app-fin-request-detail', savedId] });
        }}
      />
    );
  }

  const items = reqsQuery.data?.pages.flatMap((p) => p.items) ?? [];
  const total = reqsQuery.data?.pages[0]?.total ?? 0;
  const extraFilterLabel = resolveDrawerFilterLabel(
    filterChip,
    PRIMARY_TAB_VALUES,
    ALL_FILTER_OPTIONS,
  );

  const renderRequestRow = ({ item: req }: { item: PaymentRequest }) => {
    const summary = summarizePaymentRequestStatus(req);
    const metaParts = [req.requestNo, req.expenseTypeName || undefined, summary.secondaryText].filter(
      Boolean,
    );

    return (
      <RecordRow
        icon={ReceiptText}
        iconColor={colors.moduleFinance}
        title={req.payeeNameSnapshot}
        badge={summary.badge}
        alertBadge={summary.alertBadge}
        primaryValue={`¥ ${fmtMoney(req.amount)}`}
        subtitle={req.purpose}
        meta={metaParts.join(' · ')}
        footer={
          summary.canChaseInvoice ? (
            <View className="flex-row pt-0.5">
              <Button
                size="sm"
                variant="tonal"
                className="rounded-full"
                leftIcon={<BellRing size={14} color={colors.brandText} />}
                textClassName="text-brand-text"
                disabled={isOffline || chaseMutation.isPending}
                onPress={() => chaseMutation.mutate(req.id)}
              >
                催促回票
              </Button>
            </View>
          ) : undefined
        }
        onPress={() => router.push(`/finance/requests/${req.id}` as Href)}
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
          title={baseFilterParams.mine ? '我的申请' : '付款申请'}
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className="gap-2 pb-0.5">
          <SearchBar
            appearance="navy"
            value={keyword}
            onChangeText={setKeywordInput}
            placeholder="搜单号、收款方、事由"
          />
          <FilterBar
            tone="navy"
            options={PRIMARY_TABS}
            value={filterChip}
            onChange={setFilterChip}
            onOpenFilterSheet={() => setFilterSheetOpen(true)}
            filterButtonLabel={extraFilterLabel}
          />
        </View>
      }
      floatingAction={
        <FloatingActionButton
          label="发起申请"
          onPress={() => {
            setEditingId(0);
            setCreating(true);
          }}
        />
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <GroupedList
        data={items}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderRequestRow}
        loading={reqsQuery.isLoading}
        error={
          reqsQuery.isError
            ? reqsQuery.error instanceof Error
              ? reqsQuery.error.message
              : '请稍后重试'
            : null
        }
        onRetry={() => void reqsQuery.refetch()}
        refreshing={reqsQuery.isRefetching && !reqsQuery.isFetchingNextPage}
        onRefresh={() => void reqsQuery.refetch()}
        hasNextPage={reqsQuery.hasNextPage}
        fetchingNextPage={reqsQuery.isFetchingNextPage}
        onEndReached={() => void reqsQuery.fetchNextPage()}
        total={total}
        unit="笔"
        emptyTitle="暂无付款申请"
        emptyActionLabel={keyword || filterChip !== 'ALL' ? '重置筛选' : undefined}
        onEmptyAction={
          keyword || filterChip !== 'ALL'
            ? () => {
                setKeywordInput('');
                setFilterChip('ALL');
              }
            : undefined
        }
        hasFab
      />

      <FilterSheet
        visible={filterSheetOpen}
        title="按单据状态筛选"
        onClose={() => setFilterSheetOpen(false)}
      >
        <FilterOptionGroup
          options={ALL_FILTER_OPTIONS}
          value={filterChip}
          onChange={(val) => {
            setFilterChip(val);
            setFilterSheetOpen(false);
          }}
        />
      </FilterSheet>
    </ScreenScaffold>
  );
}

type RequestFieldKey = 'amount' | 'payee' | 'expenseType' | 'purpose';

function PaymentRequestFormView({
  editingId,
  initialData,
  isOffline,
  onClose,
  onSaved,
}: {
  editingId: number;
  initialData?: PaymentRequest | LocalPayment;
  isOffline: boolean;
  onClose: () => void;
  onSaved: (savedId: number) => void;
}) {
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const { registerSection, registerField, scrollToFirstError } = useFormErrorScroll(scrollRef);
  const { user, serverUrl } = useAuthStore();
  const scope = { serverUrl, userId: user!.id };
  const [draftId] = useState(() =>
    initialData && 'localId' in initialData ? initialData.localId : generateIdempotencyKey(),
  );

  const [companyId, setCompanyId] = useState<number | undefined>(initialData?.companyId);
  const [expenseTypeId, setExpenseTypeId] = useState<number | undefined>(initialData?.expenseTypeId);
  const [contractId, setContractId] = useState<number | undefined>(initialData?.contractId);
  const [partyId, setPartyId] = useState<number | undefined>(initialData?.partyId);
  const [partyBankAccountId, setPartyBankAccountId] = useState<number | undefined>(
    initialData && 'partyBankAccountId' in initialData ? initialData.partyBankAccountId : undefined,
  );
  const [amount, setAmount] = useState(initialData?.amount ?? '');
  const [purpose, setPurpose] = useState(initialData?.purpose ?? '');
  const [overBudgetReason, setOverBudgetReason] = useState(initialData?.overBudgetReason ?? '');
  const [touched, setTouched] = useState<Partial<Record<RequestFieldKey, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  const companiesQuery = useQuery({ queryKey: ['app-fin-companies'], queryFn: fetchCompanies });
  const expenseTypesQuery = useQuery({
    queryKey: ['app-fin-expense-types'],
    queryFn: fetchExpenseTypes,
  });
  const partiesQuery = useQuery({ queryKey: ['app-fin-parties'], queryFn: fetchParties });
  const contractsQuery = useQuery({ queryKey: ['app-fin-contracts'], queryFn: fetchContracts });
  const partyBankAccountsQuery = useQuery({
    queryKey: ['app-fin-party-banks', partyId ?? 0],
    queryFn: () => fetchPartyBankAccounts(partyId!),
    enabled: Boolean(partyId),
  });

  const effectiveCompanyId =
    companyId ?? companiesQuery.data?.find((c) => c.isDefault)?.id ?? companiesQuery.data?.[0]?.id;

  const effectivePartyBankAccountId =
    partyBankAccountId ??
    partyBankAccountsQuery.data?.find((b) => b.isDefault)?.id ??
    partyBankAccountsQuery.data?.[0]?.id;

  const selectedCompany = (companiesQuery.data ?? []).find((c) => c.id === effectiveCompanyId);
  const selectedType = (expenseTypesQuery.data ?? []).find((e) => e.id === expenseTypeId);
  const selectedParty = (partiesQuery.data ?? []).find((p) => p.id === partyId);
  const selectedContract = useMemo(
    () => (contractsQuery.data?.items ?? []).find((c) => c.id === contractId),
    [contractsQuery.data?.items, contractId],
  );
  const selectedBank = (partyBankAccountsQuery.data ?? []).find(
    (b) => b.id === effectivePartyBankAccountId,
  );

  const companyOptions = useMemo<SelectOption<number>[]>(
    () =>
      (companiesQuery.data ?? []).map((c) => ({
        value: c.id,
        label: c.name,
        subtitle: c.code,
        badge: c.isDefault ? '默认' : undefined,
        badgeTone: 'info',
        keywords: [c.code, c.name],
      })),
    [companiesQuery.data],
  );

  const expenseTypeOptions = useMemo<SelectOption<number>[]>(
    () =>
      (expenseTypesQuery.data ?? []).map((et) => ({
        value: et.id,
        label: et.name,
        subtitle: et.code,
        badge: et.requireContract ? '需合同' : undefined,
        badgeTone: 'warning',
        keywords: [et.code, et.name],
      })),
    [expenseTypesQuery.data],
  );

  const partyBankOptions = useMemo<SelectOption<number>[]>(
    () =>
      (partyBankAccountsQuery.data ?? []).map((b) => ({
        value: b.id,
        label: `${b.bankName} · ${b.bankAccountNo}`,
        subtitle: b.accountName,
        badge: b.isDefault ? '默认' : undefined,
        badgeTone: 'info',
        keywords: [b.bankName, b.bankAccountNo, b.accountName],
      })),
    [partyBankAccountsQuery.data],
  );

  const payeeCascaderOptions = useMemo<CascaderOption<number>[]>(() => {
    const contractsByParty = new Map<number, CascaderOption<number>[]>();
    for (const c of contractsQuery.data?.items ?? []) {
      const list = contractsByParty.get(c.partyId) ?? [];
      list.push({
        value: c.id,
        label: `${c.contractNo} · ${c.title}`,
        subtitle: `总额 ¥${fmtMoney(c.totalAmount)} · 已付 ¥${fmtMoney(c.paidAmount)} · 欠票 ¥${fmtMoney(c.unbilledAmount)}`,
        keywords: [c.contractNo, c.title],
      });
      contractsByParty.set(c.partyId, list);
    }

    return (partiesQuery.data ?? []).map((p) => {
      const children = contractsByParty.get(p.id);
      return {
        value: p.id,
        label: p.name,
        subtitle: p.code ? `编码 ${p.code}` : undefined,
        badge: children?.length ? `${children.length} 份合同` : undefined,
        badgeTone: 'info',
        keywords: [p.code, p.name],
        children,
      };
    });
  }, [partiesQuery.data, contractsQuery.data?.items]);

  const cascaderValue = useMemo<number[]>(() => {
    if (!partyId) return [];
    return contractId ? [partyId, contractId] : [partyId];
  }, [partyId, contractId]);

  const dirty =
    companyId !== initialData?.companyId ||
    expenseTypeId !== initialData?.expenseTypeId ||
    contractId !== initialData?.contractId ||
    partyId !== initialData?.partyId ||
    amount !== (initialData?.amount ?? '') ||
    purpose !== (initialData?.purpose ?? '') ||
    overBudgetReason !== (initialData?.overBudgetReason ?? '');

  const { requestLeave, confirmDialogProps } = useUnsavedChangesGuard({
    dirty,
    onLeave: onClose,
  });

  const fieldErrors = useMemo<Partial<Record<RequestFieldKey, string>>>(() => {
    const next: Partial<Record<RequestFieldKey, string>> = {};
    const parsedAmount = Number(amount.trim());
    if (!amount.trim()) {
      next.amount = '请输入申请金额';
    } else if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      next.amount = '请输入大于 0 的有效金额';
    }
    if (!partyId) {
      next.payee = '请选择收款方';
    } else if (selectedType?.requireContract && !contractId) {
      next.payee = '当前费用类型必须关联合同';
    }
    if (!expenseTypeId) next.expenseType = '请选择费用类型';
    if (!purpose.trim()) next.purpose = '请填写付款事由';
    return next;
  }, [expenseTypeId, partyId, contractId, selectedType?.requireContract, amount, purpose]);

  const visibleError = (key: RequestFieldKey) =>
    submitted || touched[key] ? fieldErrors[key] : undefined;

  const saveLocal = useMutation({
    networkMode: 'always',
    mutationFn: () =>
      draftRepository.save({
        ...scope,
        id: draftId,
        domain: 'payment',
        title: purpose || '付款申请',
        payload: {
          companyId: effectiveCompanyId,
          expenseTypeId,
          contractId,
          partyId,
          partyBankAccountId: effectivePartyBankAccountId,
          amount,
          purpose,
          overBudgetReason,
        },
      }),
    onSuccess: () => toast.success('已保存到本机'),
    onError: (e) => toast.error(e.message),
  });

  const saveMutation = useMutation({
    mutationFn: (submitImmediately: boolean) => {
      const payload = {
        companyId: effectiveCompanyId!,
        expenseTypeId: expenseTypeId!,
        contractId,
        partyId: partyId!,
        partyBankAccountId: effectivePartyBankAccountId,
        amount: amount.trim(),
        purpose: purpose.trim(),
        overBudgetReason: overBudgetReason.trim() || undefined,
        submitImmediately,
      };
      return editingId > 0 ? updatePaymentRequest(editingId, payload) : createPaymentRequest(payload);
    },
    onSuccess: (saved, submitImmediately) => {
      if (!editingId)
        void draftRepository.remove(scope, draftId).catch(() => toast.warning('请检查本机草稿'));
      toast.success(
        submitImmediately ? '已提交审批' : '已保存草稿',
        submitImmediately ? '付款申请已进入审批流程' : '可在列表中继续编辑或提交审批',
      );
      onSaved(saved.id);
    },
    onError: (err: Error) => toast.error('操作失败', err.message),
  });

  const handleSave = (submitImmediately: boolean) => {
    setSubmitted(true);
    const errorKeys = Object.keys(fieldErrors) as RequestFieldKey[];
    if (!effectiveCompanyId) {
      toast.warning('缺少付款主体', '请等待主体加载完成或手动选择');
      return;
    }
    if (errorKeys.length > 0) {
      scrollToFirstError(errorKeys);
      toast.warning('请完善必填项', fieldErrors[errorKeys[0]!] ?? '请检查表单输入');
      return;
    }
    saveMutation.mutate(submitImmediately);
  };

  const overflowActions = useMemo<OverflowAction[]>(() => {
    if (editingId > 0) return [];
    return [
      {
        key: 'save-local',
        label: '保存到本机草稿',
        icon: HardDriveDownload,
        disabled: saveMutation.isPending || saveLocal.isPending,
        onPress: () => saveLocal.mutate(),
      },
    ];
  }, [editingId, saveMutation.isPending, saveLocal]);

  const contractPaidRatio =
    selectedContract && Number(selectedContract.totalAmount) > 0
      ? Number(selectedContract.paidAmount) / Number(selectedContract.totalAmount)
      : 0;

  return (
    <ScreenScaffold
      branded
      scroll
      scrollRef={scrollRef}
      maxWidth="form"
      footerStyle="dock"
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title={editingId > 0 ? '编辑付款申请' : '发起付款申请'}
          onBack={requestLeave}
          actions={overflowActions}
        />
      }
      footer={
        <FloatingActionDock
          secondary={{
            label: '存草稿',
            disabled: isOffline || saveMutation.isPending || saveLocal.isPending,
            onPress: () => handleSave(false),
          }}
          primary={{
            label: '提交审批',
            icon: 'arrow',
            loading: saveMutation.isPending,
            disabled: isOffline || saveMutation.isPending || saveLocal.isPending,
            onPress: () => handleSave(true),
          }}
        />
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <Cascader
        title="选择收款方与合同"
        placeholder="请选择收款方 / 关联合同"
        searchPlaceholder="搜索收款方或合同"
        levelLabels={['收款方', '关联合同']}
        options={payeeCascaderOptions}
        value={cascaderValue}
        error={visibleError('payee')}
        changeOnSelect
        clearable
        onChange={(vals) => {
          if (vals[0] !== partyId) {
            setPartyBankAccountId(undefined);
          }
          setPartyId(vals[0]);
          setContractId(vals[1]);
          setTouched((prev) => ({ ...prev, payee: true }));
        }}
        renderTrigger={({ open }) => (
          <>
            <HeroFormStage
              label="申请付款金额（元）"
              required
              prefix="¥"
              value={amount}
              onChangeText={setAmount}
              onBlur={() => setTouched((prev) => ({ ...prev, amount: true }))}
              placeholder="0.00"
              keyboardType="decimal-pad"
              error={visibleError('amount')}
              onLayout={registerField('amount')}
              pill={{
                label: '收款方',
                value: selectedParty?.name ?? '',
                placeholder: '请选择收款方',
                onPress: open,
                error: !partyId ? visibleError('payee') : undefined,
              }}
            />

            <View className="-mt-4 gap-3">
              <SectionCard contentPadding="none" onLayout={registerSection('mainCard')}>
                {(companiesQuery.data ?? []).length > 1 ? (
                  <>
                    <SearchableSelect
                      title="选择付款主体"
                      placeholder="请选择付款主体"
                      options={companyOptions}
                      value={effectiveCompanyId}
                      onChange={(val) => setCompanyId(val)}
                      renderTrigger={({ open: openCompany }) => (
                        <FormRow
                          label="付款主体"
                          required
                          value={selectedCompany?.name}
                          placeholder="请选择"
                          onPress={openCompany}
                        />
                      )}
                    />
                    <Separator />
                  </>
                ) : null}

                <SearchableSelect
                  title="选择费用类型"
                  placeholder="请选择费用类型"
                  searchPlaceholder="搜索费用名称或编码"
                  options={expenseTypeOptions}
                  value={expenseTypeId}
                  loading={expenseTypesQuery.isLoading}
                  error={visibleError('expenseType')}
                  clearable
                  onChange={(val) => {
                    setExpenseTypeId(val);
                    setTouched((prev) => ({ ...prev, expenseType: true }));
                  }}
                  renderTrigger={({ open: openType }) => (
                    <FormRow
                      label="费用类型"
                      required
                      value={selectedType?.name}
                      placeholder="请选择"
                      badge={
                        selectedType?.requireContract
                          ? { label: '需合同', tone: 'warning' }
                          : undefined
                      }
                      error={visibleError('expenseType')}
                      onLayout={registerField('expenseType', 'mainCard')}
                      onPress={openType}
                    />
                  )}
                />

                <Separator />

                <FormRow
                  label="关联合同"
                  required={Boolean(selectedType?.requireContract)}
                  value={selectedContract?.contractNo}
                  placeholder={selectedType?.requireContract ? '必须选择合同' : '可选'}
                  tabular
                  error={partyId && selectedType?.requireContract && !contractId ? visibleError('payee') : undefined}
                  onLayout={registerField('payee', 'mainCard')}
                  onPress={open}
                  extra={
                    selectedContract ? (
                      <View className="gap-1.5 pt-0.5">
                        <ProgressBar ratio={contractPaidRatio} tone="bronze" />
                        <Text variant="caption" tone="secondary" tabular>
                          已付 {Math.round(contractPaidRatio * 100)}% · 总额 ¥
                          {fmtMoney(selectedContract.totalAmount)} · 欠票 ¥
                          {fmtMoney(selectedContract.unbilledAmount)}
                        </Text>
                      </View>
                    ) : undefined
                  }
                />

                {partyId ? (
                  <>
                    <Separator />
                    <SearchableSelect
                      title="选择收款银行账户"
                      placeholder="默认带出收款方主账户"
                      options={partyBankOptions}
                      value={effectivePartyBankAccountId}
                      loading={partyBankAccountsQuery.isLoading}
                      emptyText="该收款方暂未维护银行账户"
                      clearable
                      onChange={(val) => setPartyBankAccountId(val)}
                      renderTrigger={({ open: openBank }) => (
                        <FormRow
                          label="收款账户"
                          value={
                            selectedBank
                              ? `${selectedBank.bankName} · ${selectedBank.bankAccountNo.slice(-4)}`
                              : undefined
                          }
                          placeholder="默认账户（可选）"
                          tabular
                          badge={selectedBank?.isDefault ? { label: '默认', tone: 'neutral' } : undefined}
                          onPress={openBank}
                        />
                      )}
                    />
                  </>
                ) : null}

                <Separator />

                <FormInputRow
                  label="付款事由"
                  required
                  value={purpose}
                  onChangeText={setPurpose}
                  onBlur={() => setTouched((prev) => ({ ...prev, purpose: true }))}
                  placeholder="填写货款批次或费用说明"
                  multiline
                  error={visibleError('purpose')}
                  onLayout={registerField('purpose', 'mainCard')}
                />
              </SectionCard>

              <FormSection
                title="补充信息（超额说明）"
                collapsible
                hasValue={Boolean(overBudgetReason.trim())}
                collapsedHint="选填"
                className="shadow-sm dark:shadow-none"
              >
                <FormInputRow
                  label="超额说明"
                  value={overBudgetReason}
                  onChangeText={setOverBudgetReason}
                  placeholder="超出合同或计划总额时填写"
                  multiline
                  containerClassName="px-0 py-1"
                />
              </FormSection>
            </View>
          </>
        )}
      />

      <ConfirmDialog {...confirmDialogProps} />
    </ScreenScaffold>
  );
}
