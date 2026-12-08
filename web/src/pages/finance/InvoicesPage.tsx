import { useState } from 'react';
import {
  Alert,
  App,
  Button,
  DatePicker,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { DataTable } from '../../components/DataTable';
import { FilterField } from '../../components/SearchFilterBar';
import {
  allocateInvoice,
  deleteInvoice,
  deleteInvoiceAllocation,
  getInvoice,
  listCompanies,
  listInvoices,
  listParties,
  listPaymentRequests,
  saveInvoice,
} from '../../features/finance/api';
import { INVOICE_TYPE_LABELS, formatMoney } from '../../features/finance/labels';
import type { Invoice, InvoiceType, PaymentRequest } from '../../features/finance/types';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function InvoicesPage() {
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Invoice | null>(null);
  const [allocInvoice, setAllocInvoice] = useState<Invoice | null>(null);
  const [allocAmounts, setAllocAmounts] = useState<Record<number, number>>({});
  const [form] = Form.useForm();

  const companiesQuery = useQuery({ queryKey: ['fin-companies'], queryFn: listCompanies });
  const partiesQuery = useQuery({ queryKey: ['fin-parties'], queryFn: () => listParties() });
  const invoicesQuery = useQuery({
    queryKey: ['fin-invoices', page, keyword],
    queryFn: () => listInvoices({ page, pageSize: 20, keyword }),
  });
  const uninvoicedReqsQuery = useQuery({
    queryKey: ['fin-uninvoiced-reqs', allocInvoice?.companyId],
    queryFn: () => listPaymentRequests({ page: 1, pageSize: 100, companyId: allocInvoice?.companyId }),
    enabled: Boolean(allocInvoice),
  });

  const saveMutation = useMutation({
    mutationFn: (vals: Record<string, unknown>) => saveInvoice(vals, editing?.id),
    onSuccess: () => {
      message.success('发票已保存');
      setModalOpen(false);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['fin-invoices'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteInvoice(id),
    onSuccess: () => {
      message.success('发票已删除');
      void qc.invalidateQueries({ queryKey: ['fin-invoices'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const allocateMutation = useMutation({
    mutationFn: ({ invoiceId, items }: { invoiceId: number; items: Array<{ requestId: number; allocatedAmount: string }> }) =>
      allocateInvoice(invoiceId, items),
    onSuccess: () => {
      message.success('核销已完成');
      setAllocInvoice(null);
      setAllocAmounts({});
      void qc.invalidateQueries({ queryKey: ['fin-invoices'] });
      void qc.invalidateQueries({ queryKey: ['fin-payment-requests'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const unallocateMutation = useMutation({
    mutationFn: (allocId: number) => deleteInvoiceAllocation(allocId),
    onSuccess: async () => {
      message.success('已撤销核销');
      if (allocInvoice) {
        const refreshed = await getInvoice(allocInvoice.id);
        setAllocInvoice(refreshed);
      }
      void qc.invalidateQueries({ queryKey: ['fin-invoices'] });
      void qc.invalidateQueries({ queryKey: ['fin-payment-requests'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const openAllocate = async (inv: Invoice) => {
    try {
      const detail = await getInvoice(inv.id);
      setAllocInvoice(detail);
      setAllocAmounts({});
    } catch (err) {
      message.error(getApiErrorMessage(err));
    }
  };

  const columns: ColumnsType<Invoice> = [
    { title: '发票类型', dataIndex: 'invoiceType', width: 120, render: (v: InvoiceType) => INVOICE_TYPE_LABELS[v] ?? v },
    { title: '发票代码', dataIndex: 'invoiceCode', width: 130, render: (v: string) => v || '（数电票）' },
    { title: '发票号码', dataIndex: 'invoiceNo', width: 170 },
    { title: '销方名称', dataIndex: 'sellerName', width: 200 },
    { title: '开票日期', dataIndex: 'invoiceDate', width: 110 },
    { title: '价税合计', dataIndex: 'totalAmount', width: 120, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '已核销', dataIndex: 'allocatedAmount', width: 120, render: (v: string) => `¥ ${formatMoney(v)}` },
    {
      title: '待核销余额',
      width: 120,
      render: (_, r) => {
        const rem = Math.max(0, Number(r.totalAmount) - Number(r.allocatedAmount));
        return <Typography.Text type={rem > 0 ? 'warning' : 'success'}>¥ {formatMoney(rem)}</Typography.Text>;
      },
    },
    {
      title: '操作',
      width: 190,
      fixed: 'right',
      render: (_, record) => (
        <Space size={4}>
          <Button type="link" size="small" onClick={() => void openAllocate(record)}>核销</Button>
          <Button
            type="link"
            size="small"
            onClick={() => {
              setEditing(record);
              form.setFieldsValue({
                ...record,
                invoiceDate: dayjs(record.invoiceDate),
                amountExclTax: Number(record.amountExclTax),
                taxAmount: Number(record.taxAmount),
                totalAmount: Number(record.totalAmount),
              });
              setModalOpen(true);
            }}
          >
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            danger
            disabled={Number(record.allocatedAmount) > 0}
            onClick={() => modal.confirm({ title: '确认删除该发票？', onOk: () => deleteMutation.mutateAsync(record.id) })}
          >
            删除
          </Button>
        </Space>
      ),
    },
  ];

  const candidateReqs: PaymentRequest[] = (uninvoicedReqsQuery.data?.items ?? []).filter(
    (r) => r.invoiceStatus === 'UNINVOICED' || r.invoiceStatus === 'PARTIAL_INVOICED',
  );

  return (
    <div className="pageStack">
      <PageHeader
        title="发票台账与核销"
        description="支持增值税专票、普票及数电票建档防重，以及一票多付、一付多票多对多核销。"
        extra={
          <Button
            type="primary"
            icon={<Plus size={16} />}
            onClick={() => {
              setEditing(null);
              form.resetFields();
              const defCo = companiesQuery.data?.find((c) => c.isDefault)?.id ?? companiesQuery.data?.[0]?.id;
              form.setFieldsValue({ companyId: defCo, invoiceType: 'VAT_SPECIAL', invoiceDate: dayjs(), amountExclTax: 0, taxAmount: 0 });
              setModalOpen(true);
            }}
          >
            录入发票
          </Button>
        }
      />

      <FilterField label="关键词" wide>
        <Input.Search allowClear placeholder="发票号码、代码或销方名称" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
      </FilterField>

      {invoicesQuery.isError && <Alert type="error" showIcon title="发票加载失败" description={getApiErrorMessage(invoicesQuery.error)} />}

      <DataTable<Invoice>
        tableKey="fin-invoices"
        columns={columns}
        dataSource={invoicesQuery.data?.items ?? []}
        rowKey="id"
        loading={invoicesQuery.isLoading}
        scrollX={1350}
        page={page}
        pageSize={20}
        total={invoicesQuery.data?.total ?? 0}
        onPageChange={(p) => setPage(p)}
        onRefresh={() => void invoicesQuery.refetch()}
        refreshing={invoicesQuery.isFetching}
      />

      <Modal
        title={editing ? `编辑发票：${editing.invoiceNo}` : '录入发票'}
        open={modalOpen}
        width={600}
        onCancel={() => setModalOpen(false)}
        onOk={() => void form.submit()}
        confirmLoading={saveMutation.isPending}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(vals) =>
            saveMutation.mutate({
              ...vals,
              invoiceDate: dayjs(vals.invoiceDate).format('YYYY-MM-DD'),
              amountExclTax: String(vals.amountExclTax ?? 0),
              taxAmount: String(vals.taxAmount ?? 0),
              totalAmount: String(vals.totalAmount),
            })
          }
        >
          <Form.Item name="companyId" label="公司主体" rules={[{ required: true }]}>
            <Select options={(companiesQuery.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
          </Form.Item>
          <Space size={16}>
            <Form.Item name="invoiceType" label="发票类型" rules={[{ required: true }]}>
              <Select
                style={{ width: 180 }}
                options={Object.entries(INVOICE_TYPE_LABELS).map(([k, v]) => ({ value: k, label: v }))}
              />
            </Form.Item>
            <Form.Item name="invoiceCode" label="发票代码（数电票留空）"><Input maxLength={32} /></Form.Item>
            <Form.Item name="invoiceNo" label="发票号码" rules={[{ required: true, whitespace: true }]}><Input maxLength={32} /></Form.Item>
          </Space>
          <Form.Item name="sellerPartyId" label="关联往来方（可选）">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              onChange={(pid?: number) => {
                const p = partiesQuery.data?.find((x) => x.id === pid);
                if (p) {
                  form.setFieldValue('sellerName', p.name);
                  form.setFieldValue('sellerTaxNo', p.creditCode);
                }
              }}
              options={(partiesQuery.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
            />
          </Form.Item>
          <Space size={16}>
            <Form.Item name="sellerName" label="销方名称" rules={[{ required: true, whitespace: true }]}><Input style={{ width: 260 }} /></Form.Item>
            <Form.Item name="invoiceDate" label="开票日期" rules={[{ required: true }]}><DatePicker /></Form.Item>
          </Space>
          <Space size={16}>
            <Form.Item name="amountExclTax" label="不含税金额"><InputNumber min={0} precision={2} /></Form.Item>
            <Form.Item name="taxAmount" label="税额"><InputNumber min={0} precision={2} /></Form.Item>
            <Form.Item name="totalAmount" label="价税合计 (元)" rules={[{ required: true }]}><InputNumber min={0.01} precision={2} /></Form.Item>
          </Space>
          <Form.Item name="remark" label="备注"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>

      <Drawer
        title={`发票核销工作台：${allocInvoice?.invoiceNo ?? ''}`}
        open={Boolean(allocInvoice)}
        size="large"
        onClose={() => setAllocInvoice(null)}
        extra={
          <Button
            type="primary"
            loading={allocateMutation.isPending}
            onClick={() => {
              const items = Object.entries(allocAmounts)
                .filter(([, amt]) => amt > 0)
                .map(([reqId, amt]) => ({ requestId: Number(reqId), allocatedAmount: amt.toFixed(2) }));
              if (items.length === 0) {
                message.warning('请填写至少一笔核销金额');
                return;
              }
              allocateMutation.mutate({ invoiceId: allocInvoice!.id, items });
            }}
          >
            确认核销
          </Button>
        }
      >
        {allocInvoice && (
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Alert
              type="info"
              showIcon
              title={`发票总额 ¥${formatMoney(allocInvoice.totalAmount)} ｜ 已核销 ¥${formatMoney(allocInvoice.allocatedAmount)} ｜ 剩余可核销 ¥${formatMoney(Number(allocInvoice.totalAmount) - Number(allocInvoice.allocatedAmount))}`}
            />

            {(allocInvoice.allocations ?? []).length > 0 && (
              <div>
                <Typography.Title level={5}>已核销记录</Typography.Title>
                <Table
                  size="small"
                  pagination={false}
                  rowKey="id"
                  dataSource={allocInvoice.allocations}
                  columns={[
                    { title: '申请单号', dataIndex: 'requestNo' },
                    { title: '核销金额', dataIndex: 'allocatedAmount', render: (v: string) => `¥ ${formatMoney(v)}` },
                    {
                      title: '操作',
                      render: (_, a) => (
                        <Button type="link" danger size="small" onClick={() => unallocateMutation.mutate(a.id)}>
                          撤销
                        </Button>
                      ),
                    },
                  ]}
                />
              </div>
            )}

            <div>
              <Typography.Title level={5}>待核销付款申请</Typography.Title>
              <Table
                size="small"
                pagination={false}
                rowKey="id"
                dataSource={candidateReqs}
                columns={[
                  { title: '单号', dataIndex: 'requestNo' },
                  { title: '收款方', dataIndex: 'payeeNameSnapshot' },
                  {
                    title: '待回票额',
                    render: (_, r) => `¥ ${formatMoney(Math.max(0, Number(r.amount) - Number(r.invoicedAmount)))}`,
                  },
                  {
                    title: '本次核销 (元)',
                    render: (_, r) => (
                      <InputNumber
                        min={0}
                        max={Math.max(0, Number(r.amount) - Number(r.invoicedAmount))}
                        precision={2}
                        value={allocAmounts[r.id]}
                        onChange={(v) => setAllocAmounts((prev) => ({ ...prev, [r.id]: Number(v ?? 0) }))}
                      />
                    ),
                  },
                ]}
              />
            </div>
          </Space>
        )}
      </Drawer>
    </div>
  );
}
