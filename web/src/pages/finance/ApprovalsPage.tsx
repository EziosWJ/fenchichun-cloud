import { useState } from 'react';
import {
  Alert,
  App,
  Button,
  Descriptions,
  Drawer,
  Input,
  Modal,
  Progress,
  Space,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '../../components/PageHeader';
import { DataTable } from '../../components/DataTable';
import { approveTask, listDoneTasks, listPendingTasks, rejectTask } from '../../features/finance/api';
import { formatMoney } from '../../features/finance/labels';
import type { PendingTaskItem } from '../../features/finance/types';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function ApprovalsPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const [page, setPage] = useState(1);
  const [activeTask, setActiveTask] = useState<PendingTaskItem | null>(null);
  const [comment, setComment] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);

  const query = useQuery({
    queryKey: ['wf-tasks', tab, page],
    queryFn: () => (tab === 'pending' ? listPendingTasks({ page, pageSize: 20 }) : listDoneTasks({ page, pageSize: 20 })),
  });

  const approveMutation = useMutation({
    mutationFn: ({ id, text }: { id: number; text: string }) => approveTask(id, text),
    onSuccess: () => {
      message.success('已审批通过');
      setActiveTask(null);
      setComment('');
      void qc.invalidateQueries({ queryKey: ['wf-tasks'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, text }: { id: number; text: string }) => rejectTask(id, text),
    onSuccess: () => {
      message.success('已驳回申请');
      setRejectOpen(false);
      setActiveTask(null);
      setComment('');
      void qc.invalidateQueries({ queryKey: ['wf-tasks'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const columns: ColumnsType<PendingTaskItem> = [
    { title: '申请单号', width: 170, render: (_, r) => r.riskContext?.requestNo ?? `#${r.bizId}` },
    { title: '审批节点', dataIndex: 'nodeName', width: 120 },
    { title: '收款方', width: 180, render: (_, r) => r.riskContext?.partyName ?? '-' },
    {
      title: '本次申请',
      width: 130,
      render: (_, r) => (
        <Space size={4}>
          <Typography.Text strong>¥ {formatMoney(r.riskContext?.requestAmount)}</Typography.Text>
          {r.riskContext?.isOverBudget && <Tag color="red">超额</Tag>}
        </Space>
      ),
    },
    {
      title: '收款方总欠票',
      width: 130,
      render: (_, r) => {
        const u = r.riskContext?.partyGlobal.unbilledAmount;
        return <Typography.Text type={Number(u ?? 0) > 0 ? 'danger' : undefined}>¥ {formatMoney(u)}</Typography.Text>;
      },
    },
    { title: '申请人', width: 100, render: (_, r) => r.riskContext?.applicantName ?? '-' },
    { title: '事由', ellipsis: true, render: (_, r) => r.riskContext?.purpose ?? '-' },
    {
      title: '操作',
      width: 140,
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => { setActiveTask(record); setComment(''); }}>
          {tab === 'pending' ? '风控审批' : '查看详情'}
        </Button>
      ),
    },
  ];

  const rc = activeTask?.riskContext;

  return (
    <div className="pageStack">
      <PageHeader title="审批中心" description="审批卡片内置合同执行进度、累计已付及当前欠票额等风控上下文。" />

      <Tabs
        activeKey={tab}
        onChange={(k) => { setTab(k as 'pending' | 'done'); setPage(1); }}
        items={[
          { key: 'pending', label: '待我审批' },
          { key: 'done', label: '我已审批' },
        ]}
      />

      {query.isError && <Alert type="error" showIcon title="任务加载失败" description={getApiErrorMessage(query.error)} />}

      <DataTable<PendingTaskItem>
        tableKey={`wf-tasks-${tab}`}
        columns={columns}
        dataSource={query.data?.items ?? []}
        rowKey="taskId"
        loading={query.isLoading}
        page={page}
        pageSize={20}
        total={query.data?.total ?? 0}
        onPageChange={(p) => setPage(p)}
        onRefresh={() => void query.refetch()}
        refreshing={query.isFetching}
        onRow={(record) => ({
          onClick: (event) => {
            if ((event.target as HTMLElement).closest('button, a, input')) return;
            setActiveTask(record);
            setComment('');
          },
          style: { cursor: 'pointer' },
        })}
      />

      <Drawer
        title={`审批风控卡片：${rc?.requestNo ?? ''}`}
        open={Boolean(activeTask)}
        size="large"
        onClose={() => setActiveTask(null)}
        extra={
          tab === 'pending' && activeTask ? (
            <Space>
              <Button danger onClick={() => setRejectOpen(true)}>驳回</Button>
              <Button
                type="primary"
                loading={approveMutation.isPending}
                onClick={() => approveMutation.mutate({ id: activeTask.taskId, text: comment || '同意' })}
              >
                同意付款
              </Button>
            </Space>
          ) : null
        }
      >
        {rc && (
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            {rc.isOverBudget && (
              <Alert
                type="error"
                showIcon
                title="超额预警：本次申请已超出合同或付款计划预算"
                description={`超额说明：${rc.overBudgetReason}`}
              />
            )}

            <Descriptions bordered column={2} size="small" title="申请摘要">
              <Descriptions.Item label="公司主体">{rc.companyName}</Descriptions.Item>
              <Descriptions.Item label="费用类型">{rc.expenseTypeName}</Descriptions.Item>
              <Descriptions.Item label="本次申请">
                <Typography.Text strong type="danger">¥ {formatMoney(rc.requestAmount)}</Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="申请人 / 部门">{rc.applicantName} / {rc.deptName || '-'}</Descriptions.Item>
              <Descriptions.Item label="收款方" span={2}>{rc.partyName}</Descriptions.Item>
              <Descriptions.Item label="收款账号" span={2}>
                {rc.payeeBank ? `${rc.payeeBank} / ${rc.payeeAccount}` : '未指定收款账号'}
              </Descriptions.Item>
              <Descriptions.Item label="付款事由" span={2}>{rc.purpose}</Descriptions.Item>
            </Descriptions>

            {rc.contract && (
              <Descriptions bordered column={2} size="small" title={`合同风控：${rc.contract.contractNo}`}>
                <Descriptions.Item label="合同名称" span={2}>{rc.contract.title}</Descriptions.Item>
                <Descriptions.Item label="合同总额">¥ {formatMoney(rc.contract.totalAmount)}</Descriptions.Item>
                <Descriptions.Item label="累计已付">¥ {formatMoney(rc.contract.paidAmount)}</Descriptions.Item>
                <Descriptions.Item label="付款比例" span={2}>
                  <Progress percent={Math.min(100, Math.round(rc.contract.paidRatio * 100))} size="small" />
                </Descriptions.Item>
                <Descriptions.Item label="累计已回票">¥ {formatMoney(rc.contract.invoicedAmount)}</Descriptions.Item>
                <Descriptions.Item label="合同当前欠票">
                  <Typography.Text type={Number(rc.contract.unbilledAmount) > 0 ? 'danger' : undefined} strong>
                    ¥ {formatMoney(rc.contract.unbilledAmount)}
                  </Typography.Text>
                </Descriptions.Item>
              </Descriptions>
            )}

            <Descriptions bordered column={3} size="small" title="收款方全局欠票风控">
              <Descriptions.Item label="累计实付">¥ {formatMoney(rc.partyGlobal.paidAmount)}</Descriptions.Item>
              <Descriptions.Item label="累计已回票">¥ {formatMoney(rc.partyGlobal.invoicedAmount)}</Descriptions.Item>
              <Descriptions.Item label="全局欠票额">
                <Typography.Text type={Number(rc.partyGlobal.unbilledAmount) > 0 ? 'danger' : undefined} strong>
                  ¥ {formatMoney(rc.partyGlobal.unbilledAmount)}
                </Typography.Text>
              </Descriptions.Item>
            </Descriptions>

            {tab === 'pending' && (
              <Input.TextArea
                rows={2}
                placeholder="审批意见（可选，同意默认填“同意”）"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            )}
          </Space>
        )}
      </Drawer>

      <Modal
        title="驳回付款申请"
        open={rejectOpen}
        onCancel={() => setRejectOpen(false)}
        confirmLoading={rejectMutation.isPending}
        onOk={() => {
          if (!comment.trim()) {
            message.warning('请填写驳回原因');
            return;
          }
          rejectMutation.mutate({ id: activeTask!.taskId, text: comment });
        }}
      >
        <Input.TextArea
          rows={3}
          placeholder="请输入驳回原因（必填）"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </Modal>
    </div>
  );
}
