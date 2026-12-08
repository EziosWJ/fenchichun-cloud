import { useState } from 'react';
import {
  Alert,
  App,
  Button,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { PageHeader } from '../../components/PageHeader';
import { DataTable } from '../../components/DataTable';
import {
  cashierReturnRequest,
  createPaymentRecord,
  listBankAccounts,
  listCashierQueue,
} from '../../features/finance/api';
import { ACCOUNT_TYPE_LABELS, PayStatusTag, formatMoney } from '../../features/finance/labels';
import type { PaymentMethod, PaymentRequest } from '../../features/finance/types';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function CashierQueuePage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [payingReq, setPayingReq] = useState<PaymentRequest | null>(null);
  const [returnReq, setReturnReq] = useState<PaymentRequest | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('BANK_TRANSFER');
  const [form] = Form.useForm();

  const queueQuery = useQuery({
    queryKey: ['fin-cashier-queue', page],
    queryFn: () => listCashierQueue({ page, pageSize: 20 }),
  });
  const accountsQuery = useQuery({
    queryKey: ['fin-bank-accounts', payingReq?.companyId],
    queryFn: () => listBankAccounts(payingReq ? { companyId: payingReq.companyId } : undefined),
    enabled: Boolean(payingReq),
  });

  const payMutation = useMutation({
    mutationFn: (vals: Record<string, unknown>) => createPaymentRecord(vals),
    onSuccess: (res) => {
      if (res.balanceWarning) {
        message.warning('实付已登记，注意：付款账户当前余额不足（已触发预警）');
      } else {
        message.success('实付流水已登记');
      }
      setPayingReq(null);
      void qc.invalidateQueries({ queryKey: ['fin-cashier-queue'] });
      void qc.invalidateQueries({ queryKey: ['fin-bank-accounts'] });
      void qc.invalidateQueries({ queryKey: ['fin-payment-requests'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const returnMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => cashierReturnRequest(id, reason),
    onSuccess: () => {
      message.success('已退回给业务员修改');
      setReturnReq(null);
      setReturnReason('');
      void qc.invalidateQueries({ queryKey: ['fin-cashier-queue'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const openPay = (record: PaymentRequest) => {
    setPayingReq(record);
    setPaymentMethod('BANK_TRANSFER');
    const remain = Math.max(0, Number(record.amount) - Number(record.paidAmount));
    form.resetFields();
    form.setFieldsValue({
      paymentMethod: 'BANK_TRANSFER',
      amount: remain,
      payDate: dayjs(),
    });
  };

  const columns: ColumnsType<PaymentRequest> = [
    { title: '申请单号', dataIndex: 'requestNo', width: 170 },
    { title: '收款方', dataIndex: 'payeeNameSnapshot', width: 180 },
    {
      title: '收款账户',
      width: 220,
      render: (_, r) => (r.payeeBankSnapshot ? `${r.payeeBankSnapshot} / ${r.payeeAccountSnapshot}` : '-'),
    },
    { title: '申请总额', dataIndex: 'amount', width: 120, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '已付金额', dataIndex: 'paidAmount', width: 120, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '付款状态', dataIndex: 'payStatus', width: 100, render: (v) => <PayStatusTag status={v} /> },
    { title: '申请人', dataIndex: 'applicantName', width: 100 },
    {
      title: '操作',
      width: 170,
      fixed: 'right',
      render: (_, record) => (
        <Space size={4}>
          <Button type="primary" size="small" onClick={() => openPay(record)}>录入实付</Button>
          {record.payStatus === 'UNPAID' && (
            <Button danger size="small" onClick={() => { setReturnReq(record); setReturnReason(''); }}>退回</Button>
          )}
        </Space>
      ),
    },
  ];

  const availableAccounts = (accountsQuery.data ?? []).filter((a) => {
    if (a.status !== 1) return false;
    if (paymentMethod === 'ACCEPTANCE_BILL') return a.accountType === 'ACCEPTANCE_BILL';
    if (paymentMethod === 'CASH') return a.accountType === 'CASH';
    return a.accountType === 'BANK_CURRENT';
  });

  return (
    <div className="pageStack">
      <PageHeader title="出纳待付队列" description="仅展示已审批通过且未付清的付款申请，支持分批打款与承兑汇票背书。" />

      {queueQuery.isError && <Alert type="error" showIcon title="待付队列加载失败" description={getApiErrorMessage(queueQuery.error)} />}

      <DataTable<PaymentRequest>
        tableKey="fin-cashier-queue"
        columns={columns}
        dataSource={queueQuery.data?.items ?? []}
        rowKey="id"
        loading={queueQuery.isLoading}
        scrollX={1200}
        page={page}
        pageSize={20}
        total={queueQuery.data?.total ?? 0}
        onPageChange={(p) => setPage(p)}
        onRefresh={() => void queueQuery.refetch()}
        refreshing={queueQuery.isFetching}
      />

      <Modal
        title={`录入实付流水：${payingReq?.requestNo ?? ''}`}
        open={Boolean(payingReq)}
        width={560}
        onCancel={() => setPayingReq(null)}
        onOk={() => void form.submit()}
        confirmLoading={payMutation.isPending}
        destroyOnHidden
      >
        {payingReq && (
          <Form
            form={form}
            layout="vertical"
            onFinish={(vals) =>
              payMutation.mutate({
                requestId: payingReq.id,
                bankAccountId: vals.bankAccountId,
                paymentMethod: vals.paymentMethod,
                amount: String(vals.amount),
                payDate: dayjs(vals.payDate).format('YYYY-MM-DD'),
                billNo: vals.billNo ?? '',
                maturityDate: vals.maturityDate ? dayjs(vals.maturityDate).format('YYYY-MM-DD') : null,
                remark: vals.remark ?? '',
              })
            }
          >
            <Typography.Paragraph type="secondary">
              收款方：{payingReq.payeeNameSnapshot} ｜ 剩余待付：¥ {formatMoney(Number(payingReq.amount) - Number(payingReq.paidAmount))}
            </Typography.Paragraph>
            <Form.Item name="paymentMethod" label="付款方式" rules={[{ required: true }]}>
              <Select
                onChange={(v: PaymentMethod) => {
                  setPaymentMethod(v);
                  form.setFieldValue('bankAccountId', undefined);
                }}
                options={[
                  { value: 'BANK_TRANSFER', label: '银行转账（扣活期户）' },
                  { value: 'CASH', label: '现金支付（扣现金户）' },
                  { value: 'ACCEPTANCE_BILL', label: '银行承兑汇票（记承兑户）' },
                ]}
              />
            </Form.Item>
            <Form.Item name="bankAccountId" label="付款资金账户" rules={[{ required: true }]}>
              <Select
                options={availableAccounts.map((a) => ({
                  value: a.id,
                  label: `${a.accountName} [${ACCOUNT_TYPE_LABELS[a.accountType]}] (余额 ¥${formatMoney(a.currentBalance)})`,
                }))}
              />
            </Form.Item>
            <Space size={16}>
              <Form.Item name="amount" label="本次实付金额 (元)" rules={[{ required: true }]}>
                <InputNumber min={0.01} precision={2} style={{ width: 200 }} />
              </Form.Item>
              <Form.Item name="payDate" label="实付日期" rules={[{ required: true }]}>
                <DatePicker />
              </Form.Item>
            </Space>
            {paymentMethod === 'ACCEPTANCE_BILL' && (
              <Space size={16}>
                <Form.Item name="billNo" label="汇票号码" rules={[{ required: true, whitespace: true }]}>
                  <Input maxLength={100} />
                </Form.Item>
                <Form.Item name="maturityDate" label="票据到期日" rules={[{ required: true }]}>
                  <DatePicker />
                </Form.Item>
              </Space>
            )}
            <Form.Item name="remark" label="备注">
              <Input.TextArea rows={2} maxLength={500} />
            </Form.Item>
          </Form>
        )}
      </Modal>

      <Modal
        title={`退回付款申请：${returnReq?.requestNo ?? ''}`}
        open={Boolean(returnReq)}
        onCancel={() => setReturnReq(null)}
        confirmLoading={returnMutation.isPending}
        onOk={() => {
          if (!returnReason.trim()) {
            message.warning('请填写退回原因');
            return;
          }
          returnMutation.mutate({ id: returnReq!.id, reason: returnReason });
        }}
      >
        <Input.TextArea rows={3} placeholder="请输入收款账号错误等退回原因（必填）" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} />
      </Modal>
    </div>
  );
}
