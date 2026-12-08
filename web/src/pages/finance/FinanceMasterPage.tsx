import { useState } from 'react';
import { App, Button, Drawer, Form, Input, Modal, Space, Switch, Table, Tabs, Tag } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import {
  createParty,
  deletePartyBankAccount,
  listCompanies,
  listExpenseTypes,
  listParties,
  listPartyBankAccounts,
  saveCompany,
  saveExpenseType,
  savePartyBankAccount,
} from '../../features/finance/api';
import type { Company, ExpenseType, Party } from '../../features/finance/types';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function FinanceMasterPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();

  const [companyOpen, setCompanyOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [etOpen, setEtOpen] = useState(false);
  const [editingEt, setEditingEt] = useState<ExpenseType | null>(null);
  const [partyOpen, setPartyOpen] = useState(false);
  const [accountParty, setAccountParty] = useState<Party | null>(null);
  const [accModalOpen, setAccModalOpen] = useState(false);

  const [companyForm] = Form.useForm();
  const [etForm] = Form.useForm();
  const [partyForm] = Form.useForm();
  const [accForm] = Form.useForm();

  const companiesQuery = useQuery({ queryKey: ['fin-companies'], queryFn: listCompanies });
  const etQuery = useQuery({ queryKey: ['fin-expense-types-all'], queryFn: () => listExpenseTypes(false) });
  const partiesQuery = useQuery({ queryKey: ['fin-parties'], queryFn: () => listParties() });
  const partyAccQuery = useQuery({
    queryKey: ['fin-party-accounts', accountParty?.id],
    queryFn: () => listPartyBankAccounts(accountParty!.id),
    enabled: Boolean(accountParty),
  });

  const saveCompanyMutation = useMutation({
    mutationFn: (vals: Partial<Company>) => saveCompany(vals, editingCompany?.id),
    onSuccess: () => {
      message.success('公司主体已保存');
      setCompanyOpen(false);
      void qc.invalidateQueries({ queryKey: ['fin-companies'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const saveEtMutation = useMutation({
    mutationFn: (vals: Partial<ExpenseType>) => saveExpenseType(vals, editingEt?.id),
    onSuccess: () => {
      message.success('费用类型已保存');
      setEtOpen(false);
      void qc.invalidateQueries({ queryKey: ['fin-expense-types-all'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const createPartyMutation = useMutation({
    mutationFn: (vals: { name: string; phone?: string; creditCode?: string }) => createParty(vals),
    onSuccess: () => {
      message.success('收款方已添加');
      setPartyOpen(false);
      void qc.invalidateQueries({ queryKey: ['fin-parties'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const saveAccMutation = useMutation({
    mutationFn: (vals: Record<string, unknown>) => savePartyBankAccount(accountParty!.id, vals),
    onSuccess: () => {
      message.success('收款账户已保存');
      setAccModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['fin-party-accounts', accountParty?.id] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  return (
    <div className="pageStack">
      <PageHeader title="业财基础档案" description="维护多公司主体、费用类型（合同/开票规则）及往来收款方银行账户。" />

      <Tabs
        items={[
          {
            key: 'company',
            label: '公司主体',
            children: (
              <Space orientation="vertical" style={{ width: '100%' }}>
                <Button
                  type="primary"
                  icon={<Plus size={14} />}
                  onClick={() => {
                    setEditingCompany(null);
                    companyForm.resetFields();
                    companyForm.setFieldsValue({ status: 1, isDefault: false });
                    setCompanyOpen(true);
                  }}
                >
                  新增公司主体
                </Button>
                <Table
                  rowKey="id"
                  size="small"
                  dataSource={companiesQuery.data ?? []}
                  columns={[
                    { title: '编码', dataIndex: 'code' },
                    { title: '名称', dataIndex: 'name' },
                    { title: '税号', dataIndex: 'taxNo' },
                    { title: '默认', dataIndex: 'isDefault', render: (v: boolean) => (v ? <Tag color="blue">默认</Tag> : '-') },
                    {
                      title: '操作',
                      render: (_, r) => (
                        <Button
                          type="link"
                          size="small"
                          onClick={() => {
                            setEditingCompany(r);
                            companyForm.setFieldsValue(r);
                            setCompanyOpen(true);
                          }}
                        >
                          编辑
                        </Button>
                      ),
                    },
                  ]}
                />
              </Space>
            ),
          },
          {
            key: 'expense',
            label: '费用类型',
            children: (
              <Space orientation="vertical" style={{ width: '100%' }}>
                <Button
                  type="primary"
                  icon={<Plus size={14} />}
                  onClick={() => {
                    setEditingEt(null);
                    etForm.resetFields();
                    etForm.setFieldsValue({ enabled: true, requireContract: false, defaultNoInvoice: false, sortOrder: 50 });
                    setEtOpen(true);
                  }}
                >
                  新增费用类型
                </Button>
                <Table
                  rowKey="id"
                  size="small"
                  dataSource={etQuery.data ?? []}
                  columns={[
                    { title: '编码', dataIndex: 'code' },
                    { title: '名称', dataIndex: 'name' },
                    { title: '必填合同', dataIndex: 'requireContract', render: (v: boolean) => (v ? <Tag color="orange">是</Tag> : '否') },
                    { title: '默认无需开票', dataIndex: 'defaultNoInvoice', render: (v: boolean) => (v ? <Tag>是</Tag> : '否') },
                    {
                      title: '操作',
                      render: (_, r) => (
                        <Button
                          type="link"
                          size="small"
                          onClick={() => {
                            setEditingEt(r);
                            etForm.setFieldsValue(r);
                            setEtOpen(true);
                          }}
                        >
                          编辑
                        </Button>
                      ),
                    },
                  ]}
                />
              </Space>
            ),
          },
          {
            key: 'party',
            label: '往来收款方',
            children: (
              <Space orientation="vertical" style={{ width: '100%' }}>
                <Button
                  type="primary"
                  icon={<Plus size={14} />}
                  onClick={() => {
                    partyForm.resetFields();
                    setPartyOpen(true);
                  }}
                >
                  新增收款方/服务商
                </Button>
                <Table
                  rowKey="id"
                  size="small"
                  dataSource={partiesQuery.data ?? []}
                  columns={[
                    { title: '编码', dataIndex: 'code' },
                    { title: '名称', dataIndex: 'name' },
                    { title: '电话', dataIndex: 'phone' },
                    { title: '统一信用代码', dataIndex: 'creditCode' },
                    {
                      title: '操作',
                      render: (_, r) => (
                        <Button type="link" size="small" onClick={() => setAccountParty(r)}>
                          收款账户
                        </Button>
                      ),
                    },
                  ]}
                />
              </Space>
            ),
          },
        ]}
      />

      <Modal title="公司主体" open={companyOpen} onCancel={() => setCompanyOpen(false)} onOk={() => void companyForm.submit()} confirmLoading={saveCompanyMutation.isPending}>
        <Form form={companyForm} layout="vertical" onFinish={(vals) => saveCompanyMutation.mutate(vals)}>
          <Form.Item name="code" label="编码" rules={[{ required: true }]}><Input disabled={Boolean(editingCompany)} /></Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="taxNo" label="税号"><Input /></Form.Item>
          <Form.Item name="isDefault" label="设为默认公司" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>

      <Modal title="费用类型" open={etOpen} onCancel={() => setEtOpen(false)} onOk={() => void etForm.submit()} confirmLoading={saveEtMutation.isPending}>
        <Form form={etForm} layout="vertical" onFinish={(vals) => saveEtMutation.mutate(vals)}>
          <Form.Item name="code" label="编码" rules={[{ required: true }]}><Input disabled={Boolean(editingEt)} /></Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="requireContract" label="必填关联合同" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="defaultNoInvoice" label="默认无需开票" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>

      <Modal title="新增收款方/服务商" open={partyOpen} onCancel={() => setPartyOpen(false)} onOk={() => void partyForm.submit()} confirmLoading={createPartyMutation.isPending}>
        <Form form={partyForm} layout="vertical" onFinish={(vals) => createPartyMutation.mutate(vals)}>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="phone" label="联系电话"><Input /></Form.Item>
          <Form.Item name="creditCode" label="统一社会信用代码"><Input /></Form.Item>
        </Form>
      </Modal>

      <Drawer
        title={`收款账户：${accountParty?.name ?? ''}`}
        open={Boolean(accountParty)}
        size="large"
        onClose={() => setAccountParty(null)}
        extra={
          <Button
            type="primary"
            icon={<Plus size={14} />}
            onClick={() => {
              accForm.resetFields();
              accForm.setFieldsValue({ accountName: accountParty?.name, isDefault: true, status: 1 });
              setAccModalOpen(true);
            }}
          >
            添加账户
          </Button>
        }
      >
        <Table
          rowKey="id"
          size="small"
          dataSource={partyAccQuery.data ?? []}
          columns={[
            { title: '户名', dataIndex: 'accountName' },
            { title: '开户行', dataIndex: 'bankName' },
            { title: '账号', dataIndex: 'bankAccountNo' },
            { title: '默认', dataIndex: 'isDefault', render: (v: boolean) => (v ? <Tag color="blue">默认</Tag> : '-') },
            {
              title: '操作',
              render: (_, r) => (
                <Button
                  type="link"
                  danger
                  size="small"
                  onClick={async () => {
                    await deletePartyBankAccount(accountParty!.id, r.id);
                    void qc.invalidateQueries({ queryKey: ['fin-party-accounts', accountParty?.id] });
                  }}
                >
                  删除
                </Button>
              ),
            },
          ]}
        />
      </Drawer>

      <Modal title="添加收款账户" open={accModalOpen} onCancel={() => setAccModalOpen(false)} onOk={() => void accForm.submit()} confirmLoading={saveAccMutation.isPending}>
        <Form form={accForm} layout="vertical" onFinish={(vals) => saveAccMutation.mutate(vals)}>
          <Form.Item name="accountName" label="开户名称" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="bankName" label="开户银行" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="bankAccountNo" label="银行账号" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="isDefault" label="设为默认" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
