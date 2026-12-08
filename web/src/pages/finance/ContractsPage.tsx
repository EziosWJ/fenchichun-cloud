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
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { DataTable } from '../../components/DataTable';
import { FilterField } from '../../components/SearchFilterBar';
import {
  getContract,
  listCompanies,
  listContracts,
  listParties,
  replacePaymentPlans,
  saveContract,
  updateContractStatus,
} from '../../features/finance/api';
import { formatMoney } from '../../features/finance/labels';
import type { Contract, PaymentPlan } from '../../features/finance/types';
import { getApiErrorMessage } from '../../lib/api/errors';

const STATUS_LABEL: Record<string, { text: string; color: string }> = {
  ACTIVE: { text: '执行中', color: 'processing' },
  COMPLETED: { text: '已完成', color: 'success' },
  TERMINATED: { text: '已终止', color: 'default' },
};

export default function ContractsPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Contract | null>(null);
  const [planDrawerContract, setPlanDrawerContract] = useState<Contract | null>(null);
  const [plans, setPlans] = useState<PaymentPlan[]>([]);
  const [form] = Form.useForm();

  const companiesQuery = useQuery({ queryKey: ['fin-companies'], queryFn: listCompanies });
  const partiesQuery = useQuery({ queryKey: ['fin-parties'], queryFn: () => listParties() });
  const contractsQuery = useQuery({
    queryKey: ['fin-contracts', page, pageSize, keyword, statusFilter],
    queryFn: () => listContracts({ page, pageSize, keyword, status: statusFilter }),
  });

  const saveMutation = useMutation({
    mutationFn: (values: Record<string, unknown>) => saveContract(values, editing?.id),
    onSuccess: () => {
      message.success(editing ? '合同已更新' : '合同已创建');
      setModalOpen(false);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['fin-contracts'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const planMutation = useMutation({
    mutationFn: () => replacePaymentPlans(planDrawerContract!.id, plans),
    onSuccess: () => {
      message.success('分期付款计划已保存');
      setPlanDrawerContract(null);
      void qc.invalidateQueries({ queryKey: ['fin-contracts'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => updateContractStatus(id, status),
    onSuccess: () => {
      message.success('合同状态已更新');
      void qc.invalidateQueries({ queryKey: ['fin-contracts'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    const defaultCompany = companiesQuery.data?.find((c) => c.isDefault)?.id ?? companiesQuery.data?.[0]?.id;
    form.setFieldsValue({ companyId: defaultCompany });
    setModalOpen(true);
  };

  const openEdit = (record: Contract) => {
    setEditing(record);
    form.setFieldsValue({
      companyId: record.companyId,
      contractNo: record.contractNo,
      title: record.title,
      partyId: record.partyId,
      totalAmount: Number(record.totalAmount),
      signedDate: record.signedDate ? dayjs(record.signedDate) : undefined,
      remark: record.remark,
    });
    setModalOpen(true);
  };

  const openPlans = async (record: Contract) => {
    try {
      const detail = await getContract(record.id);
      setPlanDrawerContract(detail);
      setPlans(
        (detail.plans ?? []).length > 0
          ? detail.plans!
          : [{ stageName: '首付款', planAmount: '0.00', dueDate: dayjs().format('YYYY-MM-DD'), sortOrder: 1, remark: '' }],
      );
    } catch (err) {
      message.error(getApiErrorMessage(err));
    }
  };

  const columns: ColumnsType<Contract> = [
    { title: '合同编号', dataIndex: 'contractNo', width: 150 },
    { title: '合同名称', dataIndex: 'title', width: 220 },
    { title: '往来方', dataIndex: 'partyName', width: 180 },
    { title: '合同总额', dataIndex: 'totalAmount', width: 130, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '累计已付', dataIndex: 'paidAmount', width: 130, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '已回票', dataIndex: 'invoicedAmount', width: 130, render: (v: string) => `¥ ${formatMoney(v)}` },
    {
      title: '当前欠票',
      dataIndex: 'unbilledAmount',
      width: 130,
      render: (v: string) => (
        <Typography.Text type={Number(v) > 0 ? 'danger' : undefined}>¥ {formatMoney(v)}</Typography.Text>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v: string) => {
        const s = STATUS_LABEL[v] ?? { text: v, color: 'default' };
        return <Tag color={s.color}>{s.text}</Tag>;
      },
    },
    { title: '负责人', dataIndex: 'ownerName', width: 100 },
    {
      title: '操作',
      width: 220,
      fixed: 'right',
      render: (_, record) => (
        <Space size={4}>
          <Button type="link" size="small" onClick={() => openEdit(record)}>编辑</Button>
          <Button type="link" size="small" onClick={() => void openPlans(record)}>付款计划</Button>
          {record.status === 'ACTIVE' && (
            <Button type="link" size="small" onClick={() => statusMutation.mutate({ id: record.id, status: 'COMPLETED' })}>
              办结
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="合同台账"
        description="管理采购与费用合同、分期付款计划及执行/回票进度。"
        extra={
          <Button type="primary" icon={<Plus size={16} />} onClick={openCreate}>
            新建合同
          </Button>
        }
      />

      <Space wrap align="end">
        <FilterField label="关键词" wide>
          <Input.Search allowClear placeholder="合同编号或名称" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
        </FilterField>
        <FilterField label="状态">
          <Select
            allowClear
            placeholder="全部状态"
            style={{ width: 140 }}
            value={statusFilter}
            onChange={(v) => { setStatusFilter(v); setPage(1); }}
            options={[
              { value: 'ACTIVE', label: '执行中' },
              { value: 'COMPLETED', label: '已完成' },
              { value: 'TERMINATED', label: '已终止' },
            ]}
          />
        </FilterField>
      </Space>

      {contractsQuery.isError && <Alert type="error" showIcon title="合同列表加载失败" description={getApiErrorMessage(contractsQuery.error)} />}

      <DataTable<Contract>
        tableKey="fin-contracts"
        columns={columns}
        dataSource={contractsQuery.data?.items ?? []}
        rowKey="id"
        loading={contractsQuery.isLoading}
        scrollX={1400}
        page={page}
        pageSize={pageSize}
        total={contractsQuery.data?.total ?? 0}
        onPageChange={(p, ps) => { setPage(p); setPageSize(ps); }}
        onRefresh={() => void contractsQuery.refetch()}
        refreshing={contractsQuery.isFetching}
      />

      <Modal
        title={editing ? `编辑合同：${editing.contractNo}` : '新建合同'}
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
              totalAmount: String(vals.totalAmount),
              signedDate: vals.signedDate ? dayjs(vals.signedDate).format('YYYY-MM-DD') : null,
            })
          }
        >
          <Form.Item name="companyId" label="所属公司主体" rules={[{ required: true }]}>
            <Select options={(companiesQuery.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
          </Form.Item>
          <Form.Item name="contractNo" label="合同编号（留空自动生成）">
            <Input maxLength={64} disabled={Boolean(editing)} />
          </Form.Item>
          <Form.Item name="title" label="合同名称" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item name="partyId" label="往来收款方" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              options={(partiesQuery.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
            />
          </Form.Item>
          <Space size={16}>
            <Form.Item name="totalAmount" label="合同总额 (元)" rules={[{ required: true }]}>
              <InputNumber min={0.01} precision={2} style={{ width: 200 }} />
            </Form.Item>
            <Form.Item name="signedDate" label="签订日期">
              <DatePicker />
            </Form.Item>
          </Space>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      <Drawer
        title={`分期付款计划：${planDrawerContract?.title ?? ''}`}
        open={Boolean(planDrawerContract)}
        size="large"
        onClose={() => setPlanDrawerContract(null)}
        extra={
          <Button type="primary" loading={planMutation.isPending} onClick={() => planMutation.mutate()}>
            保存计划
          </Button>
        }
      >
        <Space orientation="vertical" style={{ width: '100%' }} size={12}>
          {plans.map((p, idx) => (
            <Space key={idx} align="center" wrap>
              <Input
                placeholder="期次名称"
                style={{ width: 160 }}
                value={p.stageName}
                onChange={(e) => {
                  const next = [...plans];
                  next[idx] = { ...next[idx], stageName: e.target.value };
                  setPlans(next);
                }}
              />
              <InputNumber
                min={0.01}
                precision={2}
                placeholder="计划金额"
                style={{ width: 140 }}
                value={Number(p.planAmount)}
                onChange={(v) => {
                  const next = [...plans];
                  next[idx] = { ...next[idx], planAmount: String(v ?? 0) };
                  setPlans(next);
                }}
              />
              <DatePicker
                value={p.dueDate ? dayjs(p.dueDate) : undefined}
                onChange={(d) => {
                  const next = [...plans];
                  next[idx] = { ...next[idx], dueDate: d ? d.format('YYYY-MM-DD') : '' };
                  setPlans(next);
                }}
              />
              <Button
                danger
                icon={<Trash2 size={14} />}
                onClick={() => setPlans(plans.filter((_, i) => i !== idx))}
              />
            </Space>
          ))}
          <Button
            icon={<Plus size={14} />}
            onClick={() =>
              setPlans([
                ...plans,
                { stageName: `第${plans.length + 1}期`, planAmount: '0.00', dueDate: dayjs().format('YYYY-MM-DD'), sortOrder: plans.length + 1, remark: '' },
              ])
            }
          >
            新增付款期次
          </Button>
        </Space>
      </Drawer>
    </div>
  );
}
