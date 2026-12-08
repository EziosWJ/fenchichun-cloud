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
import { ArrowLeftRight, Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { DataTable } from '../../components/DataTable';
import {
  listAccountTxns,
  listBankAccounts,
  listCompanies,
  recordBankReceipt,
  saveBankAccount,
  transferBankAccounts,
} from '../../features/finance/api';
import { ACCOUNT_TYPE_LABELS, formatMoney } from '../../features/finance/labels';
import type { AccountTxn, BankAccount } from '../../features/finance/types';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function BankAccountsPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [accountOpen, setAccountOpen] = useState(false);
  const [editing, setEditing] = useState<BankAccount | null>(null);
  const [receiptAccount, setReceiptAccount] = useState<BankAccount | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [txnAccount, setTxnAccount] = useState<BankAccount | null>(null);
  const [txnPage, setTxnPage] = useState(1);

  const [accForm] = Form.useForm();
  const [recForm] = Form.useForm();
  const [trForm] = Form.useForm();

  const companiesQuery = useQuery({ queryKey: ['fin-companies'], queryFn: listCompanies });
  const accountsQuery = useQuery({ queryKey: ['fin-bank-accounts'], queryFn: () => listBankAccounts() });
  const txnsQuery = useQuery({
    queryKey: ['fin-account-txns', txnAccount?.id, txnPage],
    queryFn: () => listAccountTxns(txnAccount!.id, { page: txnPage, pageSize: 20 }),
    enabled: Boolean(txnAccount),
  });

  const saveMutation = useMutation({
    mutationFn: (vals: Record<string, unknown>) => saveBankAccount(vals, editing?.id),
    onSuccess: () => {
      message.success('资金账户已保存');
      setAccountOpen(false);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['fin-bank-accounts'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const receiptMutation = useMutation({
    mutationFn: ({ id, vals }: { id: number; vals: { amount: string; bizDate: string; remark: string } }) =>
      recordBankReceipt(id, vals),
    onSuccess: () => {
      message.success('手工收款已入账');
      setReceiptAccount(null);
      void qc.invalidateQueries({ queryKey: ['fin-bank-accounts'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const transferMutation = useMutation({
    mutationFn: (vals: { fromAccountId: number; toAccountId: number; amount: string; bizDate: string; remark: string }) =>
      transferBankAccounts(vals),
    onSuccess: () => {
      message.success('账户互转已完成');
      setTransferOpen(false);
      void qc.invalidateQueries({ queryKey: ['fin-bank-accounts'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const columns: ColumnsType<BankAccount> = [
    { title: '公司主体', dataIndex: 'companyName', width: 180 },
    { title: '账户名称', dataIndex: 'accountName', width: 160 },
    { title: '账户类型', dataIndex: 'accountType', width: 120, render: (v) => <Tag>{ACCOUNT_TYPE_LABELS[v as keyof typeof ACCOUNT_TYPE_LABELS] ?? v}</Tag> },
    { title: '开户行 / 账号', width: 220, render: (_, r) => (r.bankName ? `${r.bankName} ${r.accountNo}` : r.accountNo || '-') },
    { title: '期初余额', dataIndex: 'openingBalance', width: 120, render: (v: string) => `¥ ${formatMoney(v)}` },
    {
      title: '当前余额',
      dataIndex: 'currentBalance',
      width: 130,
      render: (v: string) => <Typography.Text strong type={Number(v) < 0 ? 'danger' : undefined}>¥ {formatMoney(v)}</Typography.Text>,
    },
    {
      title: '操作',
      width: 220,
      fixed: 'right',
      render: (_, record) => (
        <Space size={4}>
          <Button
            type="link"
            size="small"
            onClick={() => {
              setEditing(record);
              accForm.setFieldsValue({ ...record, openingBalance: Number(record.openingBalance) });
              setAccountOpen(true);
            }}
          >
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            onClick={() => {
              setReceiptAccount(record);
              recForm.resetFields();
              recForm.setFieldsValue({ bizDate: dayjs() });
            }}
          >
            收款
          </Button>
          <Button type="link" size="small" onClick={() => { setTxnAccount(record); setTxnPage(1); }}>
            流水
          </Button>
        </Space>
      ),
    },
  ];

  const txnColumns: ColumnsType<AccountTxn> = [
    { title: '业务日期', dataIndex: 'bizDate', width: 110 },
    { title: '类型', dataIndex: 'txnType', width: 120 },
    {
      title: '变动金额',
      dataIndex: 'amount',
      width: 120,
      render: (v: string) => (
        <Typography.Text type={Number(v) < 0 ? 'danger' : 'success'}>
          {Number(v) > 0 ? '+' : ''}¥ {formatMoney(v)}
        </Typography.Text>
      ),
    },
    { title: '变动后余额', dataIndex: 'balanceAfter', width: 120, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '经手人', dataIndex: 'operatorName', width: 100 },
    { title: '摘要', dataIndex: 'remark' },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="资金账户"
        description="维护银行活期户、现金户与承兑票据专户，支持期初余额、手工收款、内部互转与流水核对。"
        extra={
          <Space>
            <Button
              icon={<ArrowLeftRight size={16} />}
              onClick={() => {
                trForm.resetFields();
                trForm.setFieldsValue({ bizDate: dayjs() });
                setTransferOpen(true);
              }}
            >
              内部互转
            </Button>
            <Button
              type="primary"
              icon={<Plus size={16} />}
              onClick={() => {
                setEditing(null);
                accForm.resetFields();
                const defCo = companiesQuery.data?.find((c) => c.isDefault)?.id ?? companiesQuery.data?.[0]?.id;
                accForm.setFieldsValue({ companyId: defCo, accountType: 'BANK_CURRENT', openingBalance: 0, status: 1 });
                setAccountOpen(true);
              }}
            >
              新建账户
            </Button>
          </Space>
        }
      />

      {accountsQuery.isError && <Alert type="error" showIcon title="账户加载失败" description={getApiErrorMessage(accountsQuery.error)} />}

      <DataTable<BankAccount>
        tableKey="fin-bank-accounts"
        columns={columns}
        dataSource={accountsQuery.data ?? []}
        rowKey="id"
        loading={accountsQuery.isLoading}
        scrollX={1150}
        onRefresh={() => void accountsQuery.refetch()}
        refreshing={accountsQuery.isFetching}
      />

      <Modal
        title={editing ? `编辑账户：${editing.accountName}` : '新建资金账户'}
        open={accountOpen}
        onCancel={() => setAccountOpen(false)}
        onOk={() => void accForm.submit()}
        confirmLoading={saveMutation.isPending}
        destroyOnHidden
      >
        <Form
          form={accForm}
          layout="vertical"
          onFinish={(vals) => saveMutation.mutate({ ...vals, openingBalance: String(vals.openingBalance ?? 0) })}
        >
          <Form.Item name="companyId" label="公司主体" rules={[{ required: true }]}>
            <Select options={(companiesQuery.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
          </Form.Item>
          <Form.Item name="accountType" label="账户类型" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'BANK_CURRENT', label: '银行活期户' },
                { value: 'CASH', label: '现金户' },
                { value: 'ACCEPTANCE_BILL', label: '承兑票据户' },
              ]}
            />
          </Form.Item>
          <Form.Item name="accountName" label="账户名称" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={120} />
          </Form.Item>
          <Form.Item name="bankName" label="开户银行"><Input maxLength={150} /></Form.Item>
          <Form.Item name="accountNo" label="银行账号"><Input maxLength={80} /></Form.Item>
          {!editing && (
            <Form.Item name="openingBalance" label="期初余额 (元)" rules={[{ required: true }]}>
              <InputNumber precision={2} style={{ width: '100%' }} />
            </Form.Item>
          )}
          <Form.Item name="remark" label="备注"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`登记收款：${receiptAccount?.accountName ?? ''}`}
        open={Boolean(receiptAccount)}
        onCancel={() => setReceiptAccount(null)}
        onOk={() => void recForm.submit()}
        confirmLoading={receiptMutation.isPending}
        destroyOnHidden
      >
        <Form
          form={recForm}
          layout="vertical"
          onFinish={(vals) =>
            receiptMutation.mutate({
              id: receiptAccount!.id,
              vals: {
                amount: String(vals.amount),
                bizDate: dayjs(vals.bizDate).format('YYYY-MM-DD'),
                remark: vals.remark ?? '',
              },
            })
          }
        >
          <Form.Item name="amount" label="收款金额 (元)" rules={[{ required: true }]}>
            <InputNumber min={0.01} precision={2} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="bizDate" label="业务日期" rules={[{ required: true }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="remark" label="摘要"><Input maxLength={200} /></Form.Item>
        </Form>
      </Modal>

      <Modal
        title="资金账户内部互转"
        open={transferOpen}
        onCancel={() => setTransferOpen(false)}
        onOk={() => void trForm.submit()}
        confirmLoading={transferMutation.isPending}
        destroyOnHidden
      >
        <Form
          form={trForm}
          layout="vertical"
          onFinish={(vals) =>
            transferMutation.mutate({
              fromAccountId: vals.fromAccountId,
              toAccountId: vals.toAccountId,
              amount: String(vals.amount),
              bizDate: dayjs(vals.bizDate).format('YYYY-MM-DD'),
              remark: vals.remark ?? '',
            })
          }
        >
          <Form.Item name="fromAccountId" label="转出账户" rules={[{ required: true }]}>
            <Select options={(accountsQuery.data ?? []).map((a) => ({ value: a.id, label: `${a.accountName} (¥${formatMoney(a.currentBalance)})` }))} />
          </Form.Item>
          <Form.Item name="toAccountId" label="转入账户" rules={[{ required: true }]}>
            <Select options={(accountsQuery.data ?? []).map((a) => ({ value: a.id, label: `${a.accountName} (¥${formatMoney(a.currentBalance)})` }))} />
          </Form.Item>
          <Form.Item name="amount" label="互转金额 (元)" rules={[{ required: true }]}>
            <InputNumber min={0.01} precision={2} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="bizDate" label="业务日期" rules={[{ required: true }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="remark" label="备注"><Input maxLength={200} /></Form.Item>
        </Form>
      </Modal>

      <Drawer
        title={`账户流水：${txnAccount?.accountName ?? ''}`}
        open={Boolean(txnAccount)}
        size="large"
        onClose={() => setTxnAccount(null)}
      >
        <DataTable<AccountTxn>
          tableKey="fin-account-txns"
          columns={txnColumns}
          dataSource={txnsQuery.data?.items ?? []}
          rowKey="id"
          loading={txnsQuery.isLoading}
          page={txnPage}
          pageSize={20}
          total={txnsQuery.data?.total ?? 0}
          onPageChange={(p) => setTxnPage(p)}
        />
      </Drawer>
    </div>
  );
}
