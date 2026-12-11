import { useState } from 'react';
import {
  Alert,
  App,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Switch,
  Tag,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { DataTable } from '../../components/DataTable';
import { listFlows, saveFlow, setFlowActive } from '../../features/finance/api';
import type { FlowDef, WorkflowNodeInput } from '../../features/finance/types';
import { listRoles } from '../../features/roles/api';
import { listUsers } from '../../features/users/api';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function WorkflowConfigPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FlowDef | null>(null);
  const [nodes, setNodes] = useState<WorkflowNodeInput[]>([]);
  const [form] = Form.useForm();

  const flowsQuery = useQuery({ queryKey: ['wf-flows'], queryFn: () => listFlows({ page: 1, pageSize: 50 }) });
  const rolesQuery = useQuery({ queryKey: ['wf-roles'], queryFn: () => listRoles({ page: 1, pageSize: 100 }) });
  const usersQuery = useQuery({ queryKey: ['wf-users'], queryFn: () => listUsers({ page: 1, pageSize: 200, status: 1 }) });

  const saveMutation = useMutation({
    mutationFn: (vals: { flowCode: string; flowName: string; isActive: boolean; priority: number; remark: string; minAmount?: number; maxAmount?: number }) => {
      const matchCondition: Record<string, unknown> = {};
      if (vals.minAmount !== undefined && vals.minAmount !== null) matchCondition.minAmount = Math.round(vals.minAmount * 100);
      if (vals.maxAmount !== undefined && vals.maxAmount !== null) matchCondition.maxAmount = Math.round(vals.maxAmount * 100);
      return saveFlow(
        {
          flowCode: vals.flowCode,
          flowName: vals.flowName,
          bizType: 'PAYMENT_REQUEST',
          isActive: vals.isActive,
          matchCondition,
          priority: vals.priority ?? 100,
          remark: vals.remark ?? '',
          nodes: nodes.map((n, idx) => ({ ...n, stepOrder: idx + 1 })),
        },
        editing?.id,
      );
    },
    onSuccess: () => {
      message.success('审批模板已保存');
      setModalOpen(false);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['wf-flows'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const activeMutation = useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) => setFlowActive(id, active),
    onSuccess: () => {
      message.success('模板状态已更新');
      void qc.invalidateQueries({ queryKey: ['wf-flows'] });
    },
    onError: (err) => message.error(getApiErrorMessage(err)),
  });

  const columns: ColumnsType<FlowDef> = [
    { title: '模板编码', dataIndex: 'flowCode', width: 150 },
    { title: '模板名称', dataIndex: 'flowName', width: 200 },
    { title: '版本', dataIndex: 'version', width: 80, render: (v: number) => `v${v}` },
    { title: '优先级', dataIndex: 'priority', width: 80 },
    {
      title: '审批节点',
      render: (_, r) => (
        <Space wrap size={4}>
          {(r.nodes ?? []).map((n) => (
            <Tag key={n.stepOrder}>{`${n.stepOrder}.${n.nodeName}(${n.approveMode})`}</Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '启用',
      dataIndex: 'isActive',
      width: 90,
      render: (v: boolean, r) => (
        <Switch checked={v} onChange={(checked) => activeMutation.mutate({ id: r.id, active: checked })} />
      ),
    },
    {
      title: '操作',
      width: 120,
      render: (_, r) => (
        <Button
          type="link"
          size="small"
          onClick={() => {
            setEditing(r);
            const mc = r.matchCondition as { minAmount?: number; maxAmount?: number };
            form.setFieldsValue({
              flowCode: r.flowCode,
              flowName: r.flowName,
              isActive: r.isActive,
              priority: r.priority,
              remark: r.remark,
              minAmount: mc?.minAmount !== undefined ? mc.minAmount / 100 : undefined,
              maxAmount: mc?.maxAmount !== undefined ? mc.maxAmount / 100 : undefined,
            });
            setNodes(r.nodes ?? []);
            setModalOpen(true);
          }}
        >
          升级版本
        </Button>
      ),
    },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="审批流配置"
        description="支持按金额区间配置多级审批模板，节点支持指定用户、部门主管或角色（或签/会签）。"
        extra={
          <Button
            type="primary"
            icon={<Plus size={16} />}
            onClick={() => {
              setEditing(null);
              form.resetFields();
              form.setFieldsValue({ isActive: true, priority: 100 });
              setNodes([{ stepOrder: 1, nodeName: '付款审批人终审', approverType: 'ROLE', approverRefId: undefined, approveMode: 'OR' }]);
              setModalOpen(true);
            }}
          >
            新建模板
          </Button>
        }
      />

      {flowsQuery.isError && <Alert type="error" showIcon title="加载失败" description={getApiErrorMessage(flowsQuery.error)} />}

      <DataTable<FlowDef>
        tableKey="wf-flows"
        columns={columns}
        dataSource={flowsQuery.data?.items ?? []}
        rowKey="id"
        loading={flowsQuery.isLoading}
        onRefresh={() => void flowsQuery.refetch()}
        refreshing={flowsQuery.isFetching}
      />

      <Modal
        title={editing ? `升级模板版本：${editing.flowName}` : '新建审批模板'}
        open={modalOpen}
        width={720}
        onCancel={() => setModalOpen(false)}
        onOk={() => void form.submit()}
        confirmLoading={saveMutation.isPending}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={(vals) => saveMutation.mutate(vals)}>
          <Space size={16}>
            <Form.Item name="flowCode" label="模板编码" rules={[{ required: true }]}><Input disabled={Boolean(editing)} /></Form.Item>
            <Form.Item name="flowName" label="模板名称" rules={[{ required: true }]}><Input style={{ width: 240 }} /></Form.Item>
            <Form.Item name="priority" label="优先级（越小越优先）"><InputNumber min={1} /></Form.Item>
          </Space>
          <Space size={16}>
            <Form.Item name="minAmount" label="触发金额下限 (元)"><InputNumber min={0} precision={2} /></Form.Item>
            <Form.Item name="maxAmount" label="触发金额上限 (元)"><InputNumber min={0} precision={2} /></Form.Item>
            <Form.Item name="isActive" label="立即启用" valuePropName="checked"><Switch /></Form.Item>
          </Space>

          <Space orientation="vertical" style={{ width: '100%' }} size={8}>
            {nodes.map((n, idx) => (
              <Space key={idx} wrap>
                <Input
                  placeholder="节点名称"
                  style={{ width: 140 }}
                  value={n.nodeName}
                  onChange={(e) => {
                    const next = [...nodes];
                    next[idx] = { ...next[idx], nodeName: e.target.value };
                    setNodes(next);
                  }}
                />
                <Select
                  style={{ width: 130 }}
                  value={n.approverType}
                  onChange={(v) => {
                    const next = [...nodes];
                    next[idx] = { ...next[idx], approverType: v, approverRefId: undefined };
                    setNodes(next);
                  }}
                  options={[
                    { value: 'ROLE', label: '指定角色' },
                    { value: 'DEPT_LEADER', label: '部门主管' },
                    { value: 'USER', label: '指定人员' },
                  ]}
                />
                {n.approverType === 'ROLE' && (
                  <Select
                    style={{ width: 150 }}
                    placeholder="选择角色"
                    value={n.approverRefId ?? undefined}
                    onChange={(v) => {
                      const next = [...nodes];
                      next[idx] = { ...next[idx], approverRefId: v };
                      setNodes(next);
                    }}
                    options={(rolesQuery.data?.items ?? []).map((r) => ({ value: r.id, label: r.roleName }))}
                  />
                )}
                {n.approverType === 'USER' && (
                  <Select
                    showSearch
                    optionFilterProp="label"
                    style={{ width: 150 }}
                    placeholder="选择人员"
                    value={n.approverRefId ?? undefined}
                    onChange={(v) => {
                      const next = [...nodes];
                      next[idx] = { ...next[idx], approverRefId: v };
                      setNodes(next);
                    }}
                    options={(usersQuery.data?.items ?? []).map((u) => ({ value: u.id, label: u.nickname }))}
                  />
                )}
                <Select
                  style={{ width: 100 }}
                  value={n.approveMode}
                  onChange={(v) => {
                    const next = [...nodes];
                    next[idx] = { ...next[idx], approveMode: v };
                    setNodes(next);
                  }}
                  options={[
                    { value: 'OR', label: '或签' },
                    { value: 'AND', label: '会签' },
                  ]}
                />
                <Button danger icon={<Trash2 size={14} />} onClick={() => setNodes(nodes.filter((_, i) => i !== idx))} />
              </Space>
            ))}
            <Button
              icon={<Plus size={14} />}
              onClick={() =>
                setNodes([...nodes, { stepOrder: nodes.length + 1, nodeName: `审批节点${nodes.length + 1}`, approverType: 'ROLE', approveMode: 'OR' }])
              }
            >
              添加审批节点
            </Button>
          </Space>
        </Form>
      </Modal>
    </div>
  );
}
