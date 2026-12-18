import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Input, Separator, Text } from '@/components/ui';
import {
  Cascader,
  type CascaderOption,
  FormField,
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
  SearchBar,
  SectionHeader,
  type SelectOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner, toast } from '@/components/feedback';
import { TriStateBadges } from '@/components/business';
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
import { fmtMoney } from '@/features/finance/format';
import type { PaymentRequest } from '@/features/finance/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

import { useAuthStore } from '@/stores/auth';
import { draftRepository } from '@/services/storage';
import { generateIdempotencyKey } from '@/services/api';

type LocalPayment = Partial<PaymentRequest> & { partyBankAccountId?: number; localId: string };
type FilterChipKey = 'ALL' | 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'UNPAID' | 'UNBILLED';

const FILTER_CHIPS: { key: FilterChipKey; label: string }[] = [
  { key: 'ALL', label: '全部' },
  { key: 'PENDING', label: '审批中' },
  { key: 'APPROVED', label: '已通过' },
  { key: 'REJECTED', label: '已驳回' },
  { key: 'DRAFT', label: '草稿' },
  { key: 'UNPAID', label: '待付款' },
  { key: 'UNBILLED', label: '欠票' },
];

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
  const [page, setPage] = useState(1);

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

  const queryParams = useMemo(() => {
    const base: {
      page: number;
      pageSize: number;
      keyword?: string;
      auditStatus?: string;
      payStatus?: string;
      invoiceStatus?: string;
      mine: boolean;
    } = { page, pageSize: 20, keyword, mine: params.mine === '1' || params.draft === '1' };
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
  }, [page, keyword, filterChip, params.mine, params.draft]);

  const reqsQuery = useQuery({
    queryKey: ['app-fin-requests', queryParams],
    queryFn: () => fetchPaymentRequests(queryParams),
    enabled: !creating,
  });

  const chaseMutation = useMutation({
    mutationFn: (id: number) => chaseRequestInvoice(id),
    onSuccess: () => toast.success('已提醒', '已推送催票通知'),
    onError: (err: Error) => toast.error('操作失败', err.message),
  });

  const items = reqsQuery.data?.items ?? [];
  const total = reqsQuery.data?.total ?? 0;

  return (
    <ScreenScaffold
      scroll
      refreshing={!creating && reqsQuery.isRefetching}
      onRefresh={!creating ? () => void reqsQuery.refetch() : undefined}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title={
          creating
            ? editingId > 0
              ? '编辑付款申请'
              : '发起付款申请'
            : queryParams.mine
              ? '我的申请'
              : '付款申请'
        }
        onBack={() => safeBack(router)}
        rightSlot={
          <Button
            size="sm"
            onPress={() => {
              if (creating) {
                setCreating(false);
                if (params.local) router.setParams({ local: '' });
                setEditingId(0);
              } else {
                setEditingId(0);
                setCreating(true);
              }
            }}
          >
            {creating ? '返回列表' : '发起申请'}
          </Button>
        }
      />

      {creating ? (
        params.local && !editingId && !local.data ? (
          local.error ? (
            <ErrorState message={local.error.message} />
          ) : (
            <LoadingState />
          )
        ) : editingId > 0 && editDetailQuery.isLoading ? (
          <LoadingState message="正在加载单据内容..." />
        ) : editingId > 0 && editDetailQuery.isError ? (
          <ErrorState
            title="加载单据失败"
            message={
              editDetailQuery.error instanceof Error ? editDetailQuery.error.message : '请稍后重试'
            }
            onRetry={() => void editDetailQuery.refetch()}
          />
        ) : (
          <PaymentRequestForm
            key={editingId > 0 ? `edit-${editingId}-${editDetailQuery.data?.id ?? 0}` : 'new'}
            editingId={editingId}
            initialData={editingId > 0 ? editDetailQuery.data : local.data}
            isOffline={isOffline}
            onSaved={(savedId) => {
              setCreating(false);
              if (params.local) router.setParams({ local: '' });
              setEditingId(0);
              void qc.invalidateQueries({ queryKey: ['app-fin-requests'] });
              void qc.invalidateQueries({ queryKey: ['app-fin-request-detail', savedId] });
            }}
          />
        )
      ) : (
        <View className="gap-4 pb-6">
          <SearchBar
            value={keyword}
            onChangeText={(text) => {
              setKeywordInput(text);
              setPage(1);
            }}
            placeholder="搜单号、收款方、事由..."
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {FILTER_CHIPS.map((chip) => {
              const selected = filterChip === chip.key;
              return (
                <Pressable
                  key={chip.key}
                  onPress={() => {
                    setFilterChip(chip.key);
                    setPage(1);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className={cn(
                    'min-h-[34px] items-center justify-center rounded-full border px-3.5 py-1',
                    selected ? 'border-brand-text/40 bg-brand-subtle' : 'border-border bg-surface',
                  )}
                >
                  <Text
                    variant="caption"
                    tone={selected ? 'brand' : 'secondary'}
                    className={selected ? 'font-semibold' : 'font-normal'}
                  >
                    {chip.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {reqsQuery.isLoading ? (
            <LoadingState message="正在加载付款申请..." />
          ) : reqsQuery.isError ? (
            <ErrorState
              title="加载失败"
              message={reqsQuery.error instanceof Error ? reqsQuery.error.message : '请稍后重试'}
              onRetry={() => void reqsQuery.refetch()}
            />
          ) : items.length === 0 ? (
            <EmptyState
              title="暂无匹配的付款申请"
              description={
                keyword || filterChip !== 'ALL'
                  ? '请调整筛选条件或搜索关键词。'
                  : '点击右上角“发起申请”创建第一笔付款。'
              }
            />
          ) : (
            <>
              <SectionHeader title="申请单记录" description={`共 ${total} 笔 · 点击查看详情`} />
              <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                {items.map((req, idx) => (
                  <React.Fragment key={req.id}>
                    {idx > 0 ? <Separator /> : null}
                    <Pressable
                      onPress={() => router.push(`/finance/requests/${req.id}` as Href)}
                      accessibilityRole="button"
                      className="gap-2 p-4 active:bg-surface-secondary"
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
                      <Text variant="caption" tone="secondary" numberOfLines={2}>
                        {req.requestNo} · {req.expenseTypeName ?? ''} · {req.purpose}
                      </Text>
                      <TriStateBadges
                        auditStatus={req.auditStatus}
                        payStatus={req.payStatus}
                        invoiceStatus={req.invoiceStatus}
                      />
                      {Number(req.paidAmount) > Number(req.invoicedAmount) &&
                      req.invoiceStatus !== 'NOT_REQUIRED' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isOffline || chaseMutation.isPending}
                          onPress={() => chaseMutation.mutate(req.id)}
                        >
                          催促回票
                        </Button>
                      ) : null}
                    </Pressable>
                  </React.Fragment>
                ))}
              </View>

              {total > 20 ? (
                <View className="flex-row items-center justify-between">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onPress={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    上一页
                  </Button>
                  <Text variant="caption" tone="secondary" tabular>
                    第 {page} 页 · 共 {Math.max(1, Math.ceil(total / 20))} 页
                  </Text>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page * 20 >= total}
                    onPress={() => setPage((p) => p + 1)}
                  >
                    下一页
                  </Button>
                </View>
              ) : null}
            </>
          )}
        </View>
      )}
    </ScreenScaffold>
  );
}

function PaymentRequestForm({
  editingId,
  initialData,
  isOffline,
  onSaved,
}: {
  editingId: number;
  initialData?: PaymentRequest | LocalPayment;
  isOffline: boolean;
  onSaved: (savedId: number) => void;
}) {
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

  const selectedType = (expenseTypesQuery.data ?? []).find((e) => e.id === expenseTypeId);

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
        badge: b.isDefault ? '默认账户' : undefined,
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

  const selectedContract = useMemo(
    () => (contractsQuery.data?.items ?? []).find((c) => c.id === contractId),
    [contractsQuery.data?.items, contractId],
  );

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
    if (!effectiveCompanyId || !expenseTypeId || !partyId || !amount.trim() || !purpose.trim()) {
      toast.warning('请补全信息', '请填写费用类型、收款方、金额与事由');
      return;
    }
    if (selectedType?.requireContract && !contractId) {
      toast.warning('需要关联合同', '当前费用类型必须选择对应的关联合同');
      return;
    }
    saveMutation.mutate(submitImmediately);
  };

  return (
    <View className="gap-4 pb-6">
      {(companiesQuery.data ?? []).length > 1 ? (
        <FormField label="付款主体" required>
          <SearchableSelect
            title="选择付款主体"
            placeholder="请选择付款主体"
            options={companyOptions}
            value={effectiveCompanyId}
            onChange={(val) => setCompanyId(val)}
          />
        </FormField>
      ) : null}

      <FormField label="费用类型" required>
        <SearchableSelect
          title="选择费用类型"
          placeholder="请选择费用类型"
          searchPlaceholder="搜索费用名称或编码..."
          options={expenseTypeOptions}
          value={expenseTypeId}
          loading={expenseTypesQuery.isLoading}
          clearable
          onChange={(val) => setExpenseTypeId(val)}
        />
      </FormField>

      <FormField
        label="收款方与关联合同"
        required
        description={
          selectedType?.requireContract
            ? '当前费用类型必须关联合同，请选到具体合同'
            : '选定收款方后可继续选择合同，无需合同时点击底部“确认选择”'
        }
      >
        <Cascader
          title="选择收款方与合同"
          placeholder="请选择收款方 / 关联合同"
          searchPlaceholder="搜索收款方或合同..."
          levelLabels={['收款方', '关联合同']}
          options={payeeCascaderOptions}
          value={cascaderValue}
          changeOnSelect
          clearable
          onChange={(vals) => {
            if (vals[0] !== partyId) {
              setPartyBankAccountId(undefined);
            }
            setPartyId(vals[0]);
            setContractId(vals[1]);
          }}
        />
      </FormField>

      {partyId ? (
        <FormField label="收款银行账户" description="可选，默认自动带出收款方默认账户">
          <SearchableSelect
            title="选择收款银行账户"
            placeholder="请选择收款银行账户（可选）"
            options={partyBankOptions}
            value={effectivePartyBankAccountId}
            loading={partyBankAccountsQuery.isLoading}
            emptyText="该收款方暂未维护银行账户"
            clearable
            onChange={(val) => setPartyBankAccountId(val)}
          />
        </FormField>
      ) : null}

      {selectedContract ? (
        <View className="rounded-xl border border-border bg-surface-secondary px-3.5 py-2.5">
          <Text variant="caption" tone="secondary">
            已关联合同：{selectedContract.contractNo} · 总额 ¥{fmtMoney(selectedContract.totalAmount)} ·
            已付 ¥{fmtMoney(selectedContract.paidAmount)} · 欠票 ¥
            {fmtMoney(selectedContract.unbilledAmount)}
          </Text>
        </View>
      ) : null}

      <FormField label="申请金额 (元)" required>
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
      </FormField>

      <FormField label="付款事由" required>
        <Input value={purpose} onChangeText={setPurpose} placeholder="请填写货款批次或费用说明" />
      </FormField>

      <FormField label="超额说明" description="若超出合同或计划总额时必填">
        <Input value={overBudgetReason} onChangeText={setOverBudgetReason} placeholder="未超额可留空" />
      </FormField>

      {!editingId ? (
        <Button
          variant="secondary"
          disabled={saveMutation.isPending}
          loading={saveLocal.isPending}
          label="保存到本机"
          onPress={() => saveLocal.mutate()}
        />
      ) : null}
      <View className="flex-row gap-3 pt-2">
        <Button
          variant="outline"
          className="flex-1"
          disabled={isOffline || saveMutation.isPending || saveLocal.isPending}
          onPress={() => handleSave(false)}
        >
          保存服务端草稿
        </Button>
        <Button
          className="flex-1"
          disabled={isOffline || saveMutation.isPending || saveLocal.isPending}
          loading={saveMutation.isPending}
          onPress={() => handleSave(true)}
        >
          提交审批
        </Button>
      </View>
    </View>
  );
}
