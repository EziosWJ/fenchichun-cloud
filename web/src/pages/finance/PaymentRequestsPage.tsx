import { useState } from 'react';
import {
  Alert,
  App,
  Button,
  Drawer,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { DataTable } from '../../components/DataTable';
import { FilterField } from '../../components/SearchFilterBar';
import {
  chaseInvoice,
  getContract,
  listCompanies,
  listContracts,
  listExpenseTypes,
  listParties,
  listPartyBankAccounts,
  listPaymentRequests,
  savePaymentRequest,
  submitPaymentRequest,
  withdrawPaymentRequest,
} from '../../features/finance/api';
import { AuditStatusTag, InvoiceStatusTag, PayStatusTag, formatMoney } from '../../features/finance/labels';
import type { PaymentPlan, PaymentRequest } from '../../features/finance/types';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function PaymentRequestsPage() {
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [keyword, setKeyword] = useState('');
  const [auditStatus, setAuditStatus] = useState<string>();
  const [payStatus, setPayStatus] = useState<string>();
  const [invoiceStatus, setInvoiceStatus] = useState<string>();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentRequest | null>(null);
  const [selectedPartyId, setSelectedPartyId] = useState<number>();
  const [selectedContractId, setSelectedContractId] = useState<number>();
  const [selectedExpenseTypeId, setSelectedExpenseTypeId] = useState<number>();
  const [contractPlans, setContractPlans] = useState<PaymentPlan[]>([]);
  const [form] = Form.useForm();

  const companiesQuery = useQuery({ queryKey: ['fin-companies'], queryFn: listCompanies });
  const expenseTypesQuery = useQuery({ queryKey: ['fin-expense-types'], queryFn: () => listExpenseTypes(true) });
  const partiesQuery = useQuery({ queryKey: ['fin-parties'], queryFn: () => listParties() });
  const contractsQuery = useQuery({
    queryKey: ['fin-contracts-options'],
    queryFn: () => listContracts({ page: 1, pageSize: 100, status: 'ACTIVE' }),
  });
  const partyAccountsQuery = useQuery({
    queryKey: ['fin-party-accounts', selectedPartyId],
    queryFn: () => listPartyBankAccounts(selectedPartyId!),
    enabled: Boolean(selectedPartyId),
  });
  const listQuery = useQuery({
    queryKey: ['fin-payment-requests', page, pageSize, keyword, auditStatus, payStatus, invoiceStatus],
    queryFn: () => listPaymentRequests({ page, pageSize, keyword, auditStatus, payStatus, invoiceStatus }),
  });

  const selectedExpenseType = expenseTypesQuery.data?.find((e) => e.id === selectedExpenseTypeId);

  const saveMutation = useMutation({
    mutationFn: (vals: Record<string, unknown>) => savePaymentRequest(vals, editing?.id),
    onSuccess: () => {
      message.success(editing ? '付款申请已更新' : '付款申请已保存');
      setDrawerOpen(false);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['fin-payment-requests'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const submitMutation = useMutation({
    mutationFn: (id: number) => submitPaymentRequest(id),
    onSuccess: () => {
      message.success('已提交审批');
      void qc.invalidateQueries({ queryKey: ['fin-payment-requests'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const withdrawMutation = useMutation({
    mutationFn: (id: number) => withdrawPaymentRequest(id),
    onSuccess: () => {
      message.success('已撤回审批');
      void qc.invalidateQueries({ queryKey: ['fin-payment-requests'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const chaseMutation = useMutation({
    mutationFn: (id: number) => chaseInvoice(id),
    onSuccess: () => message.success('已向经手人发送催票提醒'),
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const loadContractPlans = async (cid?: number) => {
    setSelectedContractId(cid);
    if (!cid) {
      setContractPlans([]);
      return;
    }
    try {
      const c = await getContract(cid);
      setContractPlans(c.plans ?? []);
      if (!selectedPartyId) {
        setSelectedPartyId(c.partyId);
        form.setFieldValue('partyId', c.partyId);
      }
    } catch {
      setContractPlans([]);
    }
  };

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    const defaultCompany = companiesQuery.data?.find((c) => c.isDefault)?.id ?? companiesQuery.data?.[0]?.id;
    form.setFieldsValue({ companyId: defaultCompany, submitImmediately: true });
    setSelectedPartyId(undefined);
    setSelectedContractId(undefined);
    setSelectedExpenseTypeId(undefined);
    setContractPlans([]);
    setDrawerOpen(true);
  };

  const openEdit = (record: PaymentRequest) => {
    setEditing(record);
    setSelectedPartyId(record.partyId);
    setSelectedExpenseTypeId(record.expenseTypeId);
    void loadContractPlans(record.contractId ?? undefined);
    form.setFieldsValue({
      companyId: record.companyId,
      expenseTypeId: record.expenseTypeId,
      contractId: record.contractId ?? undefined,
      planId: record.planId ?? undefined,
      partyId: record.partyId,
      amount: Number(record.amount),
      purpose: record.purpose,
      overBudgetReason: record.overBudgetReason,
      submitImmediately: false,
    });
    setDrawerOpen(true);
  };

  const columns: ColumnsType<PaymentRequest> = [
    {
      title: '申请单号',
      dataIndex: 'requestNo',
      width: 170,
      render: (v: string, r) => (
        <Space size={6}>
          <span>{v}</span>
          {r.isOverBudget && <Tag color="red">超额</Tag>}
        </Space>
      ),
    },
    { title: '费用类型', dataIndex: 'expenseTypeName', width: 110 },
    { title: '收款方', dataIndex: 'payeeNameSnapshot', width: 180 },
    { title: '申请金额', dataIndex: 'amount', width: 120, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '已实付', dataIndex: 'paidAmount', width: 120, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '已回票', dataIndex: 'invoicedAmount', width: 120, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '审批状态', dataIndex: 'auditStatus', width: 100, render: (v) => <AuditStatusTag status={v} /> },
    { title: '付款状态', dataIndex: 'payStatus', width: 100, render: (v) => <PayStatusTag status={v} /> },
    { title: '发票状态', dataIndex: 'invoiceStatus', width: 100, render: (v) => <InvoiceStatusTag status={v} /> },
    { title: '经手人', dataIndex: 'applicantName', width: 100 },
    {
      title: '操作',
      width: 220,
      fixed: 'right',
      render: (_, record) => (
        <Space size={4}>
          {(record.auditStatus === 'DRAFT' || record.auditStatus === 'REJECTED' || record.auditStatus === 'WITHDRAWN') && (
            <>
              <Button type="link" size="small" onClick={() => openEdit(record)}>编辑</Button>
              <Button type="link" size="small" onClick={() => submitMutation.mutate(record.id)}>提交</Button>
            </>
          )}
          {record.auditStatus === 'PENDING' && (
            <Button
              type="link"
              size="small"
              onClick={() =>
                modal.confirm({
                  title: '确认撤回审批？',
                  onOk: () => withdrawMutation.mutateAsync(record.id),
                })
              }
            >
              撤回
            </Button>
          )}
          {(record.invoiceStatus === 'UNINVOICED' || record.invoiceStatus === 'PARTIAL_INVOICED') && Number(record.paidAmount) > 0 && (
            <Button type="link" size="small" icon={<Bell size={12} />} onClick={() => chaseMutation.mutate(record.id)}>
              催票
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="付款申请"
        description="支持按费用类型动态关联分期合同与无合同支出，追踪审批、付款、回票三态进度。"
        extra={
          <Button type="primary" icon={<Plus size={16} />} onClick={openCreate}>
            发起付款申请
          </Button>
        }
      />

      <Space wrap align="end">
        <FilterField label="关键词" wide>
          <Input.Search allowClear placeholder="单号、收款方或事由" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
        </FilterField>
        <FilterField label="审批状态">
          <Select
            allowClear
            style={{ width: 120 }}
            value={auditStatus}
            onChange={(v) => { setAuditStatus(v); setPage(1); }}
            options={[
              { value: 'DRAFT', label: '草稿' },
              { value: 'PENDING', label: '待审批' },
              { value: 'APPROVED', label: '已通过' },
              { value: 'REJECTED', label: '已驳回' },
              { value: 'WITHDRAWN', label: '已撤回' },
            ]}
          />
        </FilterField>
        <FilterField label="付款状态">
          <Select
            allowClear
            style={{ width: 120 }}
            value={payStatus}
            onChange={(v) => { setPayStatus(v); setPage(1); }}
            options={[
              { value: 'UNPAID', label: '未付款' },
              { value: 'PARTIAL_PAID', label: '部分付款' },
              { value: 'PAID', label: '已付清' },
            ]}
          />
        </FilterField>
        <FilterField label="发票状态">
          <Select
            allowClear
            style={{ width: 120 }}
            value={invoiceStatus}
            onChange={(v) => { setInvoiceStatus(v); setPage(1); }}
            options={[
              { value: 'UNINVOICED', label: '未回票' },
              { value: 'PARTIAL_INVOICED', label: '部分回票' },
              { value: 'INVOICED', label: '已回齐' },
              { value: 'NOT_REQUIRED', label: '无需开票' },
            ]}
          />
        </FilterField>
      </Space>

      {listQuery.isError && <Alert type="error" showIcon title="加载失败" description={getApiErrorMessage(listQuery.error)} />}

      <DataTable<PaymentRequest>
        tableKey="fin-payment-requests"
        columns={columns}
        dataSource={listQuery.data?.items ?? []}
        rowKey="id"
        loading={listQuery.isLoading}
        scrollX={1500}
        page={page}
        pageSize={pageSize}
        total={listQuery.data?.total ?? 0}
        onPageChange={(p, ps) => { setPage(p); setPageSize(ps); }}
        onRefresh={() => void listQuery.refetch()}
        refreshing={listQuery.isFetching}
      />

      <Drawer
        title={editing ? `编辑付款申请：${editing.requestNo}` : '发起付款申请'}
        open={drawerOpen}
        size="large"
        onClose={() => setDrawerOpen(false)}
        extra={
          <Button type="primary" loading={saveMutation.isPending} onClick={() => void form.submit()}>
            保存
          </Button>
        }
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(vals) =>
            saveMutation.mutate({
              ...vals,
              amount: String(vals.amount),
            })
          }
        >
          <Form.Item name="companyId" label="公司主体" rules={[{ required: true }]}>
            <Select options={(companiesQuery.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
          </Form.Item>
          <Form.Item name="expenseTypeId" label="费用类型" rules={[{ required: true }]}>
            <Select
              onChange={(v: number) => setSelectedExpenseTypeId(v)}
              options={(expenseTypesQuery.data ?? []).map((e) => ({
                value: e.id,
                label: `${e.name}${e.requireContract ? '（必填合同）' : ''}`,
              }))}
            />
          </Form.Item>
          <Form.Item
            name="contractId"
            label="关联合同"
            rules={selectedExpenseType?.requireContract ? [{ required: true, message: '该费用类型必须关联合同' }] : []}
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              onChange={(v?: number) => void loadContractPlans(v)}
              options={(contractsQuery.data?.items ?? []).map((c) => ({
                value: c.id,
                label: `${c.contractNo} - ${c.title}`,
              }))}
            />
          </Form.Item>
          {selectedContractId && (
            <Form.Item name="planId" label="关联分期计划（可选）">
              <Select
                allowClear
                options={contractPlans.map((p) => ({
                  value: p.id,
                  label: `${p.stageName}（¥${formatMoney(p.planAmount)} / ${p.dueDate}）`,
                }))}
              />
            </Form.Item>
          )}
          <Form.Item name="partyId" label="收款方" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              onChange={(v: number) => {
                setSelectedPartyId(v);
                form.setFieldValue('partyBankAccountId', undefined);
              }}
              options={(partiesQuery.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
            />
          </Form.Item>
          <Form.Item name="partyBankAccountId" label="收款方银行账户">
            <Select
              allowClear
              placeholder="选择收款开户行及账号"
              options={(partyAccountsQuery.data ?? []).map((a) => ({
                value: a.id,
                label: `${a.bankName} - ${a.bankAccountNo}`,
              }))}
            />
          </Form.Item>
          <Form.Item name="amount" label="本次申请金额 (元)" rules={[{ required: true }]}>
            <InputNumber min={0.01} precision={2} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="purpose" label="付款事由" rules={[{ required: true, whitespace: true }]}>
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
          <Form.Item name="overBudgetReason" label="超额说明（超出合同或计划预算时必填）">
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
          {!editing && (
            <Form.Item name="submitImmediately" label="保存后立即提交审批" valuePropName="checked">
              <Switch />
            </Form.Item>
          )}
          <Typography.Text type="secondary">提示：若申请总额超过合同或付款计划，审批卡片将自动标红提示「超额预警」。</Typography.Text>
        </Form>
      </Drawer>
    </div>
  );
}
