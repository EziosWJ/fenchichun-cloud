import { useState } from 'react';
import { Alert, App, Button, Input, Modal, Select, Space, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { DataTable } from '../../components/DataTable';
import { FilterField } from '../../components/SearchFilterBar';
import {
  confirmBookkeeping,
  downloadBookkeepingExcel,
  listPaymentRecords,
  reversePaymentRecord,
} from '../../features/finance/api';
import { PAYMENT_METHOD_LABELS, formatMoney } from '../../features/finance/labels';
import type { PaymentMethod, PaymentRecord } from '../../features/finance/types';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function BookkeepingPage() {
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [bkStatus, setBkStatus] = useState<string>();
  const [reverseTarget, setReverseTarget] = useState<PaymentRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const recordsQuery = useQuery({
    queryKey: ['fin-payment-records', page, bkStatus],
    queryFn: () => listPaymentRecords({ page, pageSize: 20, bookkeepingStatus: bkStatus }),
  });

  const confirmMutation = useMutation({
    mutationFn: (id: number) => confirmBookkeeping(id),
    onSuccess: () => {
      message.success('已确认记账并锁定实付流水');
      void qc.invalidateQueries({ queryKey: ['fin-payment-records'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const reverseMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => reversePaymentRecord(id, reason),
    onSuccess: () => {
      message.success('红冲流水已生成，账户余额与申请单状态已回滚');
      setReverseTarget(null);
      setReverseReason('');
      void qc.invalidateQueries({ queryKey: ['fin-payment-records'] });
      void qc.invalidateQueries({ queryKey: ['fin-bank-accounts'] });
      void qc.invalidateQueries({ queryKey: ['fin-payment-requests'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const columns: ColumnsType<PaymentRecord> = [
    { title: '流水ID', dataIndex: 'id', width: 80 },
    {
      title: '类型',
      dataIndex: 'recordType',
      width: 90,
      render: (v: string) => (v === 'REVERSAL' ? <Tag color="red">红冲</Tag> : <Tag color="blue">实付</Tag>),
    },
    { title: '申请单号', dataIndex: 'requestNo', width: 170 },
    { title: '收款方', dataIndex: 'payeeName', width: 170 },
    { title: '资金账户', dataIndex: 'bankAccountName', width: 150 },
    { title: '付款方式', dataIndex: 'paymentMethod', width: 120, render: (v: PaymentMethod) => PAYMENT_METHOD_LABELS[v] ?? v },
    {
      title: '金额',
      dataIndex: 'amount',
      width: 120,
      render: (v: string) => (
        <Typography.Text strong type={Number(v) < 0 ? 'danger' : undefined}>¥ {formatMoney(v)}</Typography.Text>
      ),
    },
    { title: '实付日期', dataIndex: 'payDate', width: 110 },
    { title: '出纳', dataIndex: 'cashierName', width: 100 },
    {
      title: '记账状态',
      dataIndex: 'bookkeepingStatus',
      width: 110,
      render: (v: string) => (v === 'CONFIRMED' ? <Tag color="success">已记账锁定</Tag> : <Tag color="warning">待记账</Tag>),
    },
    {
      title: '操作',
      width: 160,
      fixed: 'right',
      render: (_, record) => (
        <Space size={4}>
          {record.bookkeepingStatus === 'UNCONFIRMED' && (
            <Button
              type="primary"
              size="small"
              onClick={() =>
                modal.confirm({
                  title: '确认记账并永久锁定该流水？',
                  content: '锁定后禁止出纳修改或删除，后续纠错只能走红冲流程。',
                  onOk: () => confirmMutation.mutateAsync(record.id),
                })
              }
            >
              确认记账
            </Button>
          )}
          {record.bookkeepingStatus === 'CONFIRMED' && record.recordType === 'PAYMENT' && (
            <Button danger size="small" onClick={() => { setReverseTarget(record); setReverseReason(''); }}>
              红冲
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="记账确认与导出"
        description="财务确认记账后实付流水永久锁定；纠错需发起红冲，支持导出凭证/明细 Excel。"
        extra={
          <Button icon={<Download size={16} />} onClick={() => void downloadBookkeepingExcel()}>
            导出记账明细 (.xlsx)
          </Button>
        }
      />

      <FilterField label="记账状态">
        <Select
          allowClear
          style={{ width: 150 }}
          value={bkStatus}
          onChange={(v) => { setBkStatus(v); setPage(1); }}
          options={[
            { value: 'UNCONFIRMED', label: '待记账' },
            { value: 'CONFIRMED', label: '已记账锁定' },
          ]}
        />
      </FilterField>

      {recordsQuery.isError && <Alert type="error" showIcon title="实付流水加载失败" description={getApiErrorMessage(recordsQuery.error)} />}

      <DataTable<PaymentRecord>
        tableKey="fin-bookkeeping"
        columns={columns}
        dataSource={recordsQuery.data?.items ?? []}
        rowKey="id"
        loading={recordsQuery.isLoading}
        scrollX={1400}
        page={page}
        pageSize={20}
        total={recordsQuery.data?.total ?? 0}
        onPageChange={(p) => setPage(p)}
        onRefresh={() => void recordsQuery.refetch()}
        refreshing={recordsQuery.isFetching}
      />

      <Modal
        title={`红冲实付流水 #${reverseTarget?.id ?? ''}`}
        open={Boolean(reverseTarget)}
        onCancel={() => setReverseTarget(null)}
        confirmLoading={reverseMutation.isPending}
        onOk={() => {
          if (!reverseReason.trim()) {
            message.warning('请填写红冲原因');
            return;
          }
          reverseMutation.mutate({ id: reverseTarget!.id, reason: reverseReason });
        }}
      >
        <Typography.Paragraph type="danger">
          红冲将生成一笔负向冲销流水（¥ -{formatMoney(reverseTarget?.amount)}），并自动回滚资金账户余额与付款申请状态。
        </Typography.Paragraph>
        <Input.TextArea rows={3} placeholder="请输入红冲原因（必填）" value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} />
      </Modal>
    </div>
  );
}
