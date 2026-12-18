import { useMemo, useRef, useState } from 'react';
import {
  Alert,
  App,
  AutoComplete,
  Button,
  Drawer,
  Flex,
  Form,
  Input,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import {
  createCustomerAccount,
  createIdempotencyKey,
  execute,
  invalidateSettlementQueries,
  ledger,
} from '../../features/settlement/api';
import type { Binding, CreateCustomerAccountInput, UnboundParty } from '../../features/settlement/types';
import { formatBeijingTime } from '../../features/weighbridge/time';
import { useListDraft } from '../../hooks/useListDraft';
import { useListUrlState } from '../../hooks/useListUrlState';
import { getApiErrorMessage } from '../../lib/api/errors';

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function generateInitialPassword(length = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => PASSWORD_ALPHABET[b % PASSWORD_ALPHABET.length]).join('');
}

const config = {
  filters: {
    status: ['bound', 'unbound'],
    account: 'text',
  },
  sortKeys: [],
  pageSizeOptions: [10, 20, 50, 100],
  defaultPageSize: 20,
} as const;

export default function SettlementAccountsPage() {
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const { state, actions } = useListUrlState(config);
  const { status: bindStatus, account: accountFilter } = state.filters;
  const { draft, setKeyword } = useListDraft(state.keyword, state.filters);
  const [showUnboundList, setShowUnboundList] = useState(false);

  const [editBinding, setEditBinding] = useState<Binding | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm] = Form.useForm<CreateCustomerAccountInput>();
  const submitKeyRef = useRef<{ payloadKey: string; idempotencyKey: string } | null>(null);

  const q = useQuery({
    queryKey: ['dg-ledger', '', '', ''],
    queryFn: () => ledger({}),
    retry: false,
  });

  const data = q.data;

  const partyNameMap = useMemo(
    () => new Map((data?.parties ?? []).map((p) => [p.code, p.name])),
    [data?.parties],
  );

  const partyBoundByMap = useMemo(() => {
    const m = new Map<string, Binding>();
    for (const b of data?.bindings ?? []) {
      if (b.party) m.set(b.party, b);
    }
    return m;
  }, [data?.bindings]);

  const accountOptions = useMemo(
    () => (data?.accounts ?? ['默认']).map((a) => ({ value: a, label: a })),
    [data?.accounts],
  );

  const filteredBindings = useMemo(() => {
    const kw = state.keyword.trim().toLowerCase();
    return (data?.bindings ?? []).filter((b) => {
      if (bindStatus === 'bound' && !b.party) return false;
      if (bindStatus === 'unbound' && b.party) return false;
      if (accountFilter && b.account !== accountFilter) return false;
      if (kw) {
        const pName = (partyNameMap.get(b.party) ?? '').toLowerCase();
        const hit =
          b.username.toLowerCase().includes(kw) ||
          b.nickname.toLowerCase().includes(kw) ||
          b.phone.toLowerCase().includes(kw) ||
          b.party.toLowerCase().includes(kw) ||
          pName.includes(kw);
        if (!hit) return false;
      }
      return true;
    });
  }, [data?.bindings, bindStatus, accountFilter, state.keyword, partyNameMap]);

  const bindMutation = useMutation({
    mutationFn: execute,
    onSuccess: async () => {
      setEditBinding(null);
      await invalidateSettlementQueries(queryClient);
      await q.refetch();
      void message.success('绑定保存成功');
    },
    onError: (err) => void message.error(getApiErrorMessage(err)),
  });

  const createMutation = useMutation({
    mutationFn: ({
      input,
      idempotencyKey,
    }: {
      input: CreateCustomerAccountInput;
      idempotencyKey: string;
    }) => createCustomerAccount(input, idempotencyKey),
    onSuccess: async (res, vars) => {
      submitKeyRef.current = null;
      setCreateOpen(false);
      createForm.resetFields();
      await invalidateSettlementQueries(queryClient);
      await q.refetch();
      const createdPassword = vars.input.password;
      modal.success({
        title: `已创建客户账号 ${res.username}`,
        content: (
          <Space orientation="vertical" size="small">
            <span>登录账号：{res.username}</span>
            <span>初始密码：{createdPassword}</span>
            <Button
              size="small"
              onClick={() => {
                void navigator.clipboard
                  .writeText(`登录账号：${res.username}\n初始密码：${createdPassword}`)
                  .then(() => message.success('已复制账号和初始密码'));
              }}
            >
              复制账号与初始密码
            </Button>
          </Space>
        ),
        okText: '完成',
      });
    },
    onError: (err) => void message.error(getApiErrorMessage(err)),
  });

  function openCreateDrawer(presetParty?: string) {
    submitKeyRef.current = null;
    createForm.resetFields();
    createForm.setFieldsValue({
      party: presetParty || undefined,
      account: '默认',
      password: generateInitialPassword(),
    });
    setCreateOpen(true);
  }

  function handleCreateFinish(values: CreateCustomerAccountInput) {
    const normalized: CreateCustomerAccountInput = {
      username: values.username.trim(),
      nickname: values.nickname.trim(),
      phone: values.phone?.trim() || undefined,
      password: values.password,
      party: values.party,
      account: values.account.trim(),
    };
    const payloadKey = JSON.stringify(normalized);
    const existing = submitKeyRef.current;
    const idempotencyKey =
      existing && existing.payloadKey === payloadKey ? existing.idempotencyKey : createIdempotencyKey();
    submitKeyRef.current = { payloadKey, idempotencyKey };
    createMutation.mutate({ input: normalized, idempotencyKey });
  }

  const columns: ColumnsType<Binding> = [
    {
      title: '登录账号',
      dataIndex: 'username',
      width: 140,
      render: (v: string) => <span className="monoCode">{v}</span>,
    },
    { title: '姓名', dataIndex: 'nickname', width: 120, render: (v: string) => v || '—' },
    { title: '手机号', dataIndex: 'phone', width: 130, render: (v: string) => v || '—' },
    {
      title: '账号状态',
      dataIndex: 'status',
      width: 100,
      render: (v: number) => (v === 1 ? <Tag color="success">启用</Tag> : <Tag color="error">停用</Tag>),
    },
    {
      title: '绑定正式客户',
      width: 210,
      render: (_, r) =>
        r.party ? (
          <span>
            {partyNameMap.get(r.party) ?? r.party}{' '}
            <span className="monoCode">({r.party})</span>
          </span>
        ) : (
          <Tag color="warning">未绑定</Tag>
        ),
    },
    {
      title: '收款账户标识',
      dataIndex: 'account',
      width: 140,
      render: (v: string) => (v ? <Tag>{v}</Tag> : '—'),
    },
    {
      title: '最近登录',
      dataIndex: 'lastLoginTime',
      width: 160,
      render: (v?: string) => formatBeijingTime(v),
    },
    {
      title: '操作',
      width: 120,
      fixed: 'end',
      render: (_, r) => (
        <Button
          size="small"
          onClick={() => setEditBinding({ ...r, account: r.account || '默认' })}
        >
          {r.party ? '修改绑定' : '绑定客户'}
        </Button>
      ),
    },
  ];

  const unboundColumns: ColumnsType<UnboundParty> = [
    { title: '客户名称', dataIndex: 'name', width: 200 },
    { title: '客户编码', dataIndex: 'code', width: 140, render: (v: string) => <span className="monoCode">{v}</span> },
    { title: '历史酒糟出库车次', dataIndex: 'ticketCount', align: 'right', width: 140 },
    { title: '最近过磅日', dataIndex: 'lastDay', width: 120 },
    {
      title: '操作',
      width: 140,
      render: (_, r) => (
        <Button type="primary" size="small" onClick={() => openCreateDrawer(r.code)}>
          新建账号并绑定
        </Button>
      ),
    },
  ];

  const unboundParties = data?.unboundActiveParties ?? [];
  const busy = bindMutation.isPending || createMutation.isPending || q.isFetching;

  return (
    <div className="pageStack">
      <PageHeader
        title="客户账号"
        extra={
          <Space>
            <Button icon={<RefreshCw size={15} />} loading={q.isFetching} onClick={() => void q.refetch()}>
              刷新
            </Button>
            <Button
              type="primary"
              icon={<Plus size={15} />}
              disabled={!data}
              onClick={() => openCreateDrawer()}
            >
              新建客户账号并绑定
            </Button>
          </Space>
        }
      />

      {unboundParties.length > 0 && (
        <Alert
          type="warning"
          showIcon
          title={`有 ${unboundParties.length} 家已发生酒糟出库的正式客户尚未绑定客户账号`}
          action={
            <Button size="small" onClick={() => setShowUnboundList((v) => !v)}>
              {showUnboundList ? '收起名单' : '查看未开户客户'}
            </Button>
          }
        />
      )}

      {showUnboundList && unboundParties.length > 0 && (
        <Table<UnboundParty>
          rowKey="code"
          size="small"
          columns={unboundColumns}
          dataSource={unboundParties}
          pagination={{ pageSize: 8, hideOnSinglePage: true }}
          scroll={{ x: 760 }}
        />
      )}

      <div className="filterCard">
        <Space wrap size="middle">
          <Select
            allowClear
            placeholder="绑定状态"
            style={{ width: 130 }}
            value={bindStatus}
            onChange={(v) => actions.setFilter('status', v)}
            options={[
              { value: 'bound', label: '已绑定' },
              { value: 'unbound', label: '未绑定' },
            ]}
          />
          <Select
            allowClear
            placeholder="全部收款账户"
            style={{ width: 170 }}
            value={accountFilter}
            onChange={(v) => actions.setFilter('account', v)}
            options={accountOptions}
          />
          <Input.Search
            allowClear
            placeholder="登录账号 / 姓名 / 手机号 / 客户"
            style={{ width: 250 }}
            value={draft.keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              if (!e.target.value) actions.setKeyword('');
            }}
            onSearch={(v) => actions.setKeyword(v)}
          />
          <Button onClick={() => actions.reset()}>重置</Button>
        </Space>
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        onRetry={() => void q.refetch()}
        isEmpty={Boolean(data) && filteredBindings.length === 0}
        emptyDescription="暂无酒糟客户账号"
      >
        <Table<Binding>
          rowKey="userId"
          columns={columns}
          dataSource={filteredBindings}
          loading={q.isFetching}
          scroll={{ x: 1120 }}
          pagination={{
            current: state.page,
            pageSize: state.pageSize,
            pageSizeOptions: [10, 20, 50, 100],
            showSizeChanger: true,
            onChange: actions.setPage,
          }}
        />
      </QueryState>

      <Drawer
        open={Boolean(editBinding)}
        title={editBinding ? `绑定客户 · ${editBinding.username}` : '绑定客户'}
        onClose={() => setEditBinding(null)}
        destroyOnHidden
      >
        {editBinding && (
          <Form layout="vertical">
            <Form.Item label="正式客户" required>
              <Select
                showSearch={{ optionFilterProp: 'label' }}
                value={editBinding.party || undefined}
                placeholder="选择正式客户"
                options={(data?.parties ?? []).map((p) => {
                  const owner = partyBoundByMap.get(p.code);
                  const takenByOther = owner && owner.userId !== editBinding.userId;
                  return {
                    value: p.code,
                    disabled: Boolean(takenByOther),
                    label: takenByOther
                      ? `${p.name} · ${p.code}（已绑定 ${owner.username}）`
                      : `${p.name} · ${p.code}`,
                  };
                })}
                onChange={(party) => setEditBinding({ ...editBinding, party })}
              />
            </Form.Item>
            <Form.Item label="内部收款账户标识" required>
              <AutoComplete
                maxLength={80}
                value={editBinding.account}
                options={accountOptions}
                placeholder="默认"
                onChange={(account) => setEditBinding({ ...editBinding, account })}
              />
            </Form.Item>
            <Popconfirm
              title="绑定后该账号可查看所选客户账单，确认保存？"
              disabled={busy || !editBinding.party || !editBinding.account.trim()}
              onConfirm={() =>
                bindMutation.mutate({
                  action: 'bind',
                  userId: editBinding.userId,
                  party: editBinding.party,
                  account: editBinding.account,
                })
              }
            >
              <Button
                type="primary"
                loading={bindMutation.isPending}
                disabled={busy || !editBinding.party || !editBinding.account.trim()}
              >
                保存绑定
              </Button>
            </Popconfirm>
          </Form>
        )}
      </Drawer>

      <Drawer
        open={createOpen}
        title="新建客户账号并绑定"
        onClose={() => {
          submitKeyRef.current = null;
          setCreateOpen(false);
        }}
        destroyOnHidden
      >
        <Form
          form={createForm}
          layout="vertical"
          onFinish={handleCreateFinish}
        >
          <Form.Item
            name="username"
            label="登录账号"
            rules={[
              { required: true, message: '请输入登录账号' },
              { min: 2, max: 50, message: '长度为 2-50 个字符' },
              { pattern: /^\S+$/, message: '不能包含空白字符' },
            ]}
          >
            <Input maxLength={50} />
          </Form.Item>
          <Form.Item
            name="nickname"
            label="姓名"
            rules={[
              { required: true, message: '请输入姓名' },
              { max: 50, message: '最多 50 个字符' },
            ]}
          >
            <Input maxLength={50} />
          </Form.Item>
          <Form.Item
            name="phone"
            label="手机号"
            rules={[{ max: 20, message: '最多 20 个字符' }]}
          >
            <Input maxLength={20} />
          </Form.Item>
          <Form.Item label="初始密码" required style={{ marginBottom: 16 }}>
            <Flex gap={8}>
              <Form.Item
                name="password"
                style={{ flex: 1, marginBottom: 0 }}
                rules={[
                  { required: true, message: '请输入或生成初始密码' },
                  {
                    validator: (_, val: string | undefined) => {
                      if (!val) return Promise.resolve();
                      const utf8Bytes = new TextEncoder().encode(val).length;
                      if (val.length >= 6 && val.length <= 50 && utf8Bytes <= 72) {
                        return Promise.resolve();
                      }
                      return Promise.reject(new Error('密码须为 6-50 个字符，且 UTF-8 编码不超过 72 字节'));
                    },
                  },
                ]}
              >
                <Input.Password maxLength={50} />
              </Form.Item>
              <Button onClick={() => createForm.setFieldValue('password', generateInitialPassword())}>
                重新生成
              </Button>
            </Flex>
          </Form.Item>
          <Form.Item
            name="party"
            label="正式客户"
            rules={[{ required: true, message: '请选择正式客户' }]}
          >
            <Select
              showSearch={{ optionFilterProp: 'label' }}
              placeholder="选择未绑定的正式客户"
              options={(data?.parties ?? []).map((p) => {
                const owner = partyBoundByMap.get(p.code);
                return {
                  value: p.code,
                  disabled: Boolean(owner),
                  label: owner
                    ? `${p.name} · ${p.code}（已绑定 ${owner.username}）`
                    : `${p.name} · ${p.code}`,
                };
              })}
            />
          </Form.Item>
          <Form.Item
            name="account"
            label="内部收款账户标识"
            rules={[
              { required: true, message: '请填写收款账户标识' },
              { max: 80, message: '最多 80 个字符' },
            ]}
          >
            <AutoComplete
              maxLength={80}
              options={accountOptions}
              placeholder="默认"
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={createMutation.isPending}>
            创建并绑定
          </Button>
        </Form>
      </Drawer>
    </div>
  );
}
