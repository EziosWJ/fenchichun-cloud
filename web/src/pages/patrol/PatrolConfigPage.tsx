import { useState } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  bindTemplatePoints,
  createScheduleTemplate,
  deleteScheduleTemplate,
  listPlans,
  listPoints,
  listScheduleTemplates,
  listSites,
  updatePlan,
  updatePoint,
  updateScheduleTemplate,
} from '../../features/patrol/api';
import type {
  PatrolPoint,
  PhotoPolicy,
  ScheduleTemplate,
  ScheduleTemplateInput,
  ScheduleWindow,
} from '../../features/patrol/types';

function formatMinute(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const FOUR_TIMES_PRESET: ScheduleWindow[] = [
  { name: '早班', startMinute: 480, endMinute: 600 },
  { name: '下午', startMinute: 840, endMinute: 960 },
  { name: '晚班', startMinute: 1200, endMinute: 1320 },
  { name: '半夜', startMinute: 120, endMinute: 240 },
];

export default function PatrolConfigPage() {
  const qc = useQueryClient();
  const [siteCode, setSiteCode] = useState('');
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<ScheduleTemplate | null>(null);
  const [windows, setWindows] = useState<ScheduleWindow[]>(FOUR_TIMES_PRESET);
  const [bindModalTpl, setBindModalTpl] = useState<ScheduleTemplate | null>(null);
  const [selectedPointIds, setSelectedPointIds] = useState<number[]>([]);
  const [form] = Form.useForm<ScheduleTemplateInput>();

  const sitesQuery = useQuery({ queryKey: ['patrol', 'sites'], queryFn: listSites });
  const pointsQuery = useQuery({
    queryKey: ['patrol', 'points', siteCode],
    queryFn: () => listPoints(siteCode || undefined),
  });
  const plansQuery = useQuery({
    queryKey: ['patrol', 'plans', siteCode],
    queryFn: () => listPlans(siteCode || undefined),
  });
  const templatesQuery = useQuery({
    queryKey: ['patrol', 'templates'],
    queryFn: listScheduleTemplates,
  });

  const saveTplMutation = useMutation({
    mutationFn: (payload: { id?: number; data: ScheduleTemplateInput }) =>
      payload.id ? updateScheduleTemplate(payload.id, payload.data) : createScheduleTemplate(payload.data),
    onSuccess: () => {
      message.success('排班模板已保存');
      setTplModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['patrol'] });
    },
  });

  const deleteTplMutation = useMutation({
    mutationFn: deleteScheduleTemplate,
    onSuccess: () => {
      message.success('模板已删除');
      void qc.invalidateQueries({ queryKey: ['patrol'] });
    },
  });

  const bindMutation = useMutation({
    mutationFn: (payload: { tplId: number; pointIds: number[] }) =>
      bindTemplatePoints(payload.tplId, payload.pointIds, true),
    onSuccess: () => {
      message.success('已批量绑定巡更点');
      setBindModalTpl(null);
      setSelectedPointIds([]);
      void qc.invalidateQueries({ queryKey: ['patrol'] });
    },
  });

  const pointMutation = useMutation({
    mutationFn: (payload: { id: number; enabled?: boolean; photoPolicy?: PhotoPolicy }) =>
      updatePoint(payload.id, { enabled: payload.enabled, photoPolicy: payload.photoPolicy }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['patrol'] });
    },
  });

  const planTplMutation = useMutation({
    mutationFn: (payload: { pointId: number; templateId: number | null; required: boolean; yellowHours: number; redHours: number }) =>
      updatePlan(payload.pointId, {
        required: payload.required,
        yellowHours: payload.yellowHours || 2,
        redHours: payload.redHours > (payload.yellowHours || 2) ? payload.redHours : 4,
        templateId: payload.templateId,
      }),
    onSuccess: () => {
      message.success('点位排班已更新');
      void qc.invalidateQueries({ queryKey: ['patrol'] });
    },
  });

  const openCreateTemplate = () => {
    setEditingTpl(null);
    setWindows(FOUR_TIMES_PRESET);
    form.setFieldsValue({
      name: '一天四次标准巡检',
      mode: 'windows',
      weekdays: 127,
      yellowLeadMinutes: 15,
      yellowMinutes: 120,
      redMinutes: 240,
      enabled: true,
    });
    setTplModalOpen(true);
  };

  const openEditTemplate = (tpl: ScheduleTemplate) => {
    setEditingTpl(tpl);
    setWindows(tpl.windows.length > 0 ? tpl.windows : FOUR_TIMES_PRESET);
    form.setFieldsValue({
      name: tpl.name,
      mode: tpl.mode,
      weekdays: tpl.weekdays,
      yellowLeadMinutes: tpl.yellowLeadMinutes,
      yellowMinutes: tpl.yellowMinutes,
      redMinutes: tpl.redMinutes,
      enabled: tpl.enabled,
    });
    setTplModalOpen(true);
  };

  const handleSaveTemplate = async () => {
    const values = await form.validateFields();
    saveTplMutation.mutate({
      id: editingTpl?.id,
      data: {
        ...values,
        windows: values.mode === 'windows' ? windows : [],
      },
    });
  };

  const templateColumns: ColumnsType<ScheduleTemplate> = [
    { title: '模板名称', dataIndex: 'name', key: 'name' },
    {
      title: '模式',
      dataIndex: 'mode',
      key: 'mode',
      width: 120,
      render: (m: string) => (
        <Tag color={m === 'windows' ? 'blue' : 'default'}>
          {m === 'windows' ? '时段窗口制' : '间隔倒计时'}
        </Tag>
      ),
    },
    {
      title: '时段/阈值详情',
      key: 'detail',
      render: (_, row) =>
        row.mode === 'windows' ? (
          <Space size={4} wrap>
            {row.windows.map((w, idx) => (
              <Tag key={idx}>
                {w.name} {formatMinute(w.startMinute)}-{formatMinute(w.endMinute)}
              </Tag>
            ))}
          </Space>
        ) : (
          <span>
            黄 {Math.round(row.yellowMinutes / 60)}h / 红 {Math.round(row.redMinutes / 60)}h
          </span>
        ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 240,
      render: (_, row) => (
        <Space>
          <Button size="small" onClick={() => openEditTemplate(row)}>
            编辑
          </Button>
          <Button
            size="small"
            type="primary"
            ghost
            onClick={() => {
              setBindModalTpl(row);
              setSelectedPointIds([]);
            }}
          >
            绑定点位
          </Button>
          <Popconfirm title="确定删除该模板？" onConfirm={() => deleteTplMutation.mutate(row.id)}>
            <Button size="small" danger>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const planByPoint = new Map((plansQuery.data?.plans ?? []).map((p) => [p.pointId, p]));

  const pointColumns: ColumnsType<PatrolPoint> = [
    { title: '点位名称', dataIndex: 'name', key: 'name' },
    { title: '编号', dataIndex: 'code', key: 'code', width: 100 },
    { title: '厂区', dataIndex: 'siteName', key: 'siteName', render: (v) => v || '—' },
    {
      title: '拍照策略',
      dataIndex: 'photoPolicy',
      key: 'photoPolicy',
      width: 150,
      render: (policy: PhotoPolicy, row) => (
        <Select
          size="small"
          style={{ width: 130 }}
          value={policy || 'none'}
          onChange={(val) => pointMutation.mutate({ id: row.id, photoPolicy: val })}
          options={[
            { label: '不拍照', value: 'none' },
            { label: '可选拍照', value: 'optional' },
            { label: '必拍水印照', value: 'required' },
          ]}
        />
      ),
    },
    {
      title: '排班模板',
      key: 'template',
      width: 190,
      render: (_, row) => {
        const plan = planByPoint.get(row.id);
        return (
          <Select
            size="small"
            style={{ width: 170 }}
            value={plan?.templateId ?? 0}
            onChange={(tplId) =>
              planTplMutation.mutate({
                pointId: row.id,
                templateId: tplId || null,
                required: tplId ? true : Boolean(plan?.required),
                yellowHours: plan?.yellowHours ?? 2,
                redHours: plan?.redHours ?? 4,
              })
            }
            options={[
              { label: '默认间隔制', value: 0 },
              ...(templatesQuery.data?.templates ?? []).map((t) => ({
                label: t.name,
                value: t.id,
              })),
            ]}
          />
        );
      },
    },
    {
      title: '启用状态',
      dataIndex: 'enabled',
      key: 'enabled',
      width: 100,
      render: (enabled: boolean, row) => (
        <Switch
          checked={enabled}
          onChange={(checked) => pointMutation.mutate({ id: row.id, enabled: checked })}
        />
      ),
    },
  ];

  return (
    <Card>
      <Tabs
        items={[
          {
            key: 'templates',
            label: '排班模板配置',
            children: (
              <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                <Space>
                  <Button type="primary" onClick={openCreateTemplate}>
                    新建排班模板
                  </Button>
                </Space>
                <Table
                  rowKey="id"
                  loading={templatesQuery.isLoading}
                  dataSource={templatesQuery.data?.templates ?? []}
                  columns={templateColumns}
                  pagination={false}
                />
              </Space>
            ),
          },
          {
            key: 'points',
            label: '点位与拍照策略',
            children: (
              <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                <Select
                  style={{ width: 220 }}
                  value={siteCode}
                  onChange={setSiteCode}
                  options={[
                    { label: '全部厂区', value: '' },
                    ...(sitesQuery.data?.sites ?? []).map((s) => ({ label: s.name, value: s.code })),
                  ]}
                />
                <Table
                  rowKey="id"
                  loading={pointsQuery.isLoading}
                  dataSource={pointsQuery.data?.points ?? []}
                  columns={pointColumns}
                  pagination={{ pageSize: 15 }}
                />
              </Space>
            ),
          },
        ]}
      />

      <Modal
        title={editingTpl ? '编辑排班模板' : '新建排班模板'}
        open={tplModalOpen}
        width={640}
        onOk={() => void handleSaveTemplate()}
        confirmLoading={saveTplMutation.isPending}
        onCancel={() => setTplModalOpen(false)}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="模板名称" rules={[{ required: true, message: '请输入名称' }]}>
            <Input />
          </Form.Item>
          <Space style={{ width: '100%' }} size="middle">
            <Form.Item name="mode" label="排班模式" rules={[{ required: true }]}>
              <Select
                style={{ width: 180 }}
                options={[
                  { label: '时段窗口制（推荐）', value: 'windows' },
                  { label: '间隔倒计时制', value: 'interval' },
                ]}
              />
            </Form.Item>
            <Form.Item name="yellowLeadMinutes" label="窗尾提前黄灯(分钟)">
              <InputNumber min={0} max={180} />
            </Form.Item>
            <Form.Item name="weekdays" label="生效星期掩码">
              <InputNumber min={1} max={127} />
            </Form.Item>
          </Space>

          <Form.Item noStyle shouldUpdate={(a, b) => a.mode !== b.mode}>
            {({ getFieldValue }) =>
              getFieldValue('mode') === 'windows' ? (
                <Space direction="vertical" style={{ width: '100%' }}>
                  <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                    <span>巡检时段窗口（分钟：0~1439，结束小于开始表示跨零点）</span>
                    <Space>
                      <Button size="small" onClick={() => setWindows(FOUR_TIMES_PRESET)}>
                        填充一天四次
                      </Button>
                      <Button
                        size="small"
                        onClick={() =>
                          setWindows((prev) => [
                            ...prev,
                            { name: `时段${prev.length + 1}`, startMinute: 480, endMinute: 600 },
                          ])
                        }
                      >
                        新增窗口
                      </Button>
                    </Space>
                  </Space>
                  {windows.map((w, idx) => (
                    <Space key={idx} align="center">
                      <Input
                        style={{ width: 130 }}
                        value={w.name}
                        placeholder="窗口名"
                        onChange={(e) =>
                          setWindows((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                          )
                        }
                      />
                      <InputNumber
                        min={0}
                        max={1439}
                        value={w.startMinute}
                        addonAfter={formatMinute(w.startMinute)}
                        onChange={(v) =>
                          setWindows((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, startMinute: Number(v ?? 0) } : item,
                            ),
                          )
                        }
                      />
                      <span>至</span>
                      <InputNumber
                        min={0}
                        max={1439}
                        value={w.endMinute}
                        addonAfter={formatMinute(w.endMinute)}
                        onChange={(v) =>
                          setWindows((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, endMinute: Number(v ?? 0) } : item,
                            ),
                          )
                        }
                      />
                      <Button
                        size="small"
                        danger
                        disabled={windows.length <= 1}
                        onClick={() => setWindows((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        删
                      </Button>
                    </Space>
                  ))}
                </Space>
              ) : (
                <Space>
                  <Form.Item name="yellowMinutes" label="黄色预警(分钟)">
                    <InputNumber min={1} />
                  </Form.Item>
                  <Form.Item name="redMinutes" label="红色预警(分钟)">
                    <InputNumber min={2} />
                  </Form.Item>
                </Space>
              )
            }
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`批量绑定点位到「${bindModalTpl?.name ?? ''}」`}
        open={Boolean(bindModalTpl)}
        onOk={() => {
          if (bindModalTpl && selectedPointIds.length > 0) {
            bindMutation.mutate({ tplId: bindModalTpl.id, pointIds: selectedPointIds });
          }
        }}
        confirmLoading={bindMutation.isPending}
        onCancel={() => setBindModalTpl(null)}
      >
        <Select
          mode="multiple"
          style={{ width: '100%' }}
          placeholder="选择要应用此排班模板的巡更点"
          value={selectedPointIds}
          onChange={setSelectedPointIds}
          options={(pointsQuery.data?.points ?? []).map((p) => ({
            label: `${p.siteName ? `[${p.siteName}] ` : ''}${p.name} (${p.code})`,
            value: p.id,
          }))}
        />
      </Modal>
    </Card>
  );
}
