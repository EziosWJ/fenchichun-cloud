import styles from './SettlementPage.module.css';
import { useState } from 'react';
import {
  Alert,
  App,
  Button,
  DatePicker,
  Drawer,
  Form,
  Image,
  Input,
  Popconfirm,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery, useMutation } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { PageHeader } from '../../components/PageHeader';
import { useListUrlState } from '../../hooks/useListUrlState';
import { ledger, proof, execute } from '../../features/settlement/api';
import {
  money,
  tons,
  metrics,
  status,
  csv,
  groupLinesByDayAndPrice,
  type SettlementSegment,
} from '../../features/settlement/format';
import type { Ledger, Payment, Ticket, Summary, Binding } from '../../features/settlement/types';

const config = {
  filters: {
    party: 'text',
    from: 'date',
    to: 'date',
    tab: ['summary', 'tickets', 'payments', 'accounts', 'start'],
  },
  sortKeys: [],
  pageSizeOptions: [10, 20, 50, 100],
  defaultPageSize: 20,
} as const;
type Run = (body: Record<string, unknown>) => void;
const columns: ColumnsType<Ticket> = [
  { title: '业务日', dataIndex: 'day' },
  { title: '厂区', dataIndex: 'site' },
  { title: '磅单号', dataIndex: 'number' },
  { title: '车牌', dataIndex: 'plate' },
  { title: '净重（吨）', dataIndex: 'kg', render: tons },
  { title: '单价（元/吨）', dataIndex: 'cents', render: (n: number) => (n ? money(n) : '—') },
  { title: '金额（元）', dataIndex: 'amount', render: (n: number) => (n ? money(n) : '—') },
];
const segmentColumns: ColumnsType<SettlementSegment> = [
  { title: '业务日', dataIndex: 'day' },
  { title: '单价（元/吨）', dataIndex: 'cents', render: (n: number) => (n ? money(n) : '—') },
  { title: '车次', dataIndex: 'count' },
  { title: '净重（吨）', dataIndex: 'totalKg', render: tons },
  { title: '小计金额（元）', dataIndex: 'totalAmount', render: (n: number) => (n ? money(n) : '—') },
];
function Proof({ id }: { id: number }) {
  const [show, set] = useState(false);
  const q = useQuery({
    queryKey: ['dg-proof', id],
    queryFn: () => proof(id),
    enabled: show,
    gcTime: 0,
    retry: false,
  });
  const b = q.data?.proof;
  return b ? (
    <Image
      alt="付款截图"
      width={140}
      src={'data:image/' + (b.startsWith('/9j/') ? 'jpeg' : 'png') + ';base64,' + b}
    />
  ) : (
    <Button loading={q.isFetching} onClick={() => (show ? void q.refetch() : set(true))}>
      {q.error ? '重试加载截图' : '查看截图'}
    </Button>
  );
}
function Review({ p, finance, run, busy }: { p: Payment; finance: boolean; run: Run; busy: boolean }) {
  const [reason, set] = useState('');
  const [rows, update] = useState(p.transfers.map((t) => ({ id: t.id, serial: '', received: '' })));
  const segments = groupLinesByDayAndPrice(p.lines);
  const sortedLines = [...p.lines].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
  const totalCount = p.lines.length;
  const totalKg = p.lines.reduce((n, t) => n + t.kg, 0);
  const totalAmount = p.lines.reduce((n, t) => n + t.amount, 0);
  function patch(i: number, change: Partial<(typeof rows)[number]>) {
    update((prev) => prev.map((v, j) => (j === i ? { ...v, ...change } : v)));
  }
  function action(label: string, name: string, disabled = false) {
    return (
      <Popconfirm
        title={'确认' + label + '？'}
        disabled={busy || disabled}
        onConfirm={() =>
          run({ action: name, paymentId: p.id, reason, ...(name === 'confirm' ? { transfers: rows } : {}) })
        }
      >
        <Button
          disabled={busy || disabled}
          danger={name === 'return' || name === 'reverse'}
          type={name === 'confirm' ? 'primary' : 'default'}
        >
          {label}
        </Button>
      </Popconfirm>
    );
  }
  return (
    <Space orientation="vertical" size="middle">
      <Typography.Title level={5}>
        {p.name} · {status[p.state]} · {money(p.transfers.reduce((n, t) => n + t.amount, 0))} 元
      </Typography.Title>
      {p.changed && <Alert type="error" title="磅单已作废或归属发生变化，请核对后处理" />}
      {p.reason && <Alert type="warning" title={p.reason} />}
      <Typography.Text strong>按日期 / 单价分段小计</Typography.Text>
      <Table<SettlementSegment>
        size="small"
        pagination={false}
        columns={segmentColumns}
        rowKey="key"
        dataSource={segments}
        scroll={{ x: 560 }}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0}>
              <strong>合计</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={1}>—</Table.Summary.Cell>
            <Table.Summary.Cell index={2}>
              <strong>{totalCount}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={3}>
              <strong>{tons(totalKg)}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={4}>
              <strong>{totalAmount ? money(totalAmount) : '—'}</strong>
            </Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
      <Table size="small" columns={columns} rowKey="id" dataSource={sortedLines} scroll={{ x: 720 }} />
      {p.account && <Typography.Text>收款账户标识 {p.account}</Typography.Text>}
      {p.transfers.map((t, i) => (
        <Space wrap key={t.id}>
          <strong>
            转账 {i + 1} · {money(t.amount)} 元
          </strong>
          {finance && <Proof id={t.id} />}
          {t.serial && (
            <span>
              {t.serial} · {t.received}
            </span>
          )}
          {finance && p.state === 'review' && (
            <>
              <Input
                placeholder="银行流水号"
                maxLength={160}
                value={rows[i].serial}
                onChange={(e) => patch(i, { serial: e.target.value })}
              />
              <DatePicker
                placeholder="实际到账日期"
                maxDate={dayjs()}
                onChange={(d) => patch(i, { received: d?.format('YYYY-MM-DD') ?? '' })}
              />
            </>
          )}
        </Space>
      ))}
      {finance && p.state === 'submitted' && action('开始审核', 'review')}
      {finance &&
        p.state === 'review' &&
        action('确认到账并下账', 'confirm', p.changed || rows.some((t) => !t.received || !t.serial.trim()))}
      {finance && ['review', 'paid'].includes(p.state) && (
        <Space>
          <Input
            value={reason}
            onChange={(e) => set(e.target.value)}
            placeholder={p.state === 'paid' ? '撤销原因' : '退回原因'}
          />
          {p.state === 'paid'
            ? action('撤销下账', 'reverse', !reason.trim())
            : action('退回', 'return', !reason.trim())}
        </Space>
      )}
    </Space>
  );
}
function Accounts({ data, run, busy }: { data: Ledger; run: Run; busy: boolean }) {
  const [edit, set] = useState<Binding>();
  return (
    <>
      <Table
        rowKey="userId"
        dataSource={data.bindings}
        columns={[
          { title: '客户账号', dataIndex: 'username' },
          {
            title: '正式客户',
            render: (_, r) => data.parties.find((p) => p.code === r.party)?.name || r.party || '未绑定',
          },
          { title: '收款账户标识', dataIndex: 'account' },
          {
            title: '操作',
            render: (_, r) => (
              <Button onClick={() => set({ ...r, account: r.account || '默认' })}>绑定客户</Button>
            ),
          },
        ]}
      />
      <Drawer open={!!edit} title={edit?.username} onClose={() => set(undefined)} destroyOnHidden>
        {edit && (
          <Form layout="vertical">
            <Form.Item label="正式客户">
              <Select
                showSearch={{ optionFilterProp: 'label' }}
                value={edit.party || undefined}
                options={data.parties.map((p) => ({ value: p.code, label: p.name + ' · ' + p.code }))}
                onChange={(party) => set({ ...edit, party })}
              />
            </Form.Item>
            <Form.Item label="收款账户标识">
              <Input
                maxLength={80}
                value={edit.account}
                onChange={(e) => set({ ...edit, account: e.target.value })}
              />
            </Form.Item>
            <Popconfirm
              title="绑定后该账号可查看所选客户账单，确认保存？"
              onConfirm={() => {
                run({ action: 'bind', party: edit.party, userId: edit.userId, account: edit.account });
                set(undefined);
              }}
            >
              <Button type="primary" disabled={busy || !edit.party || !edit.account.trim()}>
                保存绑定
              </Button>
            </Popconfirm>
          </Form>
        )}
      </Drawer>
    </>
  );
}
function Opening({ run, busy }: { run: Run; busy: boolean }) {
  const [day, set] = useState('');
  const [tickets, select] = useState<number[]>([]);
  const q = useQuery({
    queryKey: ['dg-opening', day],
    enabled: !!day,
    queryFn: () => ledger({ history: true, to: dayjs(day).subtract(1, 'day').format('YYYY-MM-DD') }),
  });
  return (
    <>
      <Space wrap>
        <DatePicker
          placeholder="结算启用日"
          maxDate={dayjs()}
          onChange={(v) => {
            set(v?.format('YYYY-MM-DD') ?? '');
            select([]);
          }}
        />
        <Typography.Text>勾选启用日前尚未结清的磅单</Typography.Text>
        <Popconfirm
          title={
            '确认从 ' + day + ' 启用并带入 ' + tickets.length + ' 张历史未结磅单？启用后无法重新初始化。'
          }
          onConfirm={() => run({ action: 'start', day, tickets })}
        >
          <Button type="primary" disabled={!day || busy || !q.isSuccess}>
            确认启用
          </Button>
        </Popconfirm>
      </Space>
      {q.error && <Alert type="error" title={q.error.message} />}
      <Table
        loading={q.isFetching}
        rowKey="id"
        rowSelection={{ selectedRowKeys: tickets, onChange: (keys) => select(keys.map(Number)) }}
        columns={[{ title: '客户', dataIndex: 'name' }, ...columns]}
        dataSource={q.data?.tickets}
        scroll={{ x: 980 }}
      />
    </>
  );
}

function download(rows: Summary[]) {
  const a = document.createElement('a');
  a.download = '酒糟结算汇总.csv';
  a.href = URL.createObjectURL(new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function SettlementPage() {
  const { message } = App.useApp();
  const { state, actions } = useListUrlState(config);
  const { party, from, to, tab = 'summary' } = state.filters;
  const [id, set] = useState<number>();
  const q = useQuery({
    queryKey: ['dg-ledger', party, from, to],
    queryFn: () => ledger({ party, from, to }),
    retry: false,
  });
  const m = useMutation({
    mutationFn: execute,
    onSuccess: async (_, input) => {
      if (input.action === 'start') actions.reset();
      if (input.action !== 'review') set(undefined);
      await q.refetch();
      void message.success('操作成功');
    },
    onError: (e) => void message.error(e.message),
  });
  const data = q.data;
  const busy = m.isPending || q.isFetching || !!q.error;
  const p = data?.payments.find((v) => v.id === id);
  const paging = {
    current: state.page,
    pageSize: state.pageSize,
    onChange: actions.setPage,
    showSizeChanger: true,
  };
  const summary = data ? [data.total, ...data.summary] : [];
  const tabs = [
    { key: 'summary', label: '收款汇总' },
    { key: 'tickets', label: '磅单明细' },
    { key: 'payments', label: '付款凭证' },
  ];
  if (data?.access.admin) tabs.push({ key: 'accounts', label: '客户账号' });
  if (data?.access.finance && !data.start) tabs.push({ key: 'start', label: '启用结算' });
  const active = tabs.some((t) => t.key === tab) ? tab : 'summary';
  return (
    <>
      <PageHeader
        title="酒糟结算"
        extra={
          <Space>
            <Button loading={q.isFetching} onClick={() => void q.refetch()}>
              刷新
            </Button>
            <Button disabled={!data || busy} onClick={() => download(summary)}>
              导出汇总
            </Button>
          </Space>
        }
      />
      {q.error && <Alert type="error" title={q.error.message} />}
      {data && (
        <>
          {!data.start && <Alert type="warning" title="财务尚未启用酒糟结算" />}
          <Tabs activeKey={active} onChange={(v) => actions.setFilter('tab', v)} items={tabs} />
          {!['accounts', 'start'].includes(active) && (
            <Space wrap>
              <Select
                allowClear
                placeholder="全部客户"
                showSearch={{ optionFilterProp: 'label' }}
                popupMatchSelectWidth={300}
                className={styles.customer}
                value={party}
                onChange={(v) => actions.setFilter('party', v)}
                options={data.parties.map((r) => ({ value: r.code, label: r.name + ' · ' + r.code }))}
              />
              <DatePicker.RangePicker
                value={from && to ? [dayjs(from), dayjs(to)] : null}
                onChange={(_, v) => actions.setFilters({ from: v[0], to: v[1] })}
              />
              <Button
                onClick={() => actions.setFilters({ party: undefined, from: undefined, to: undefined })}
              >
                重置
              </Button>
              <Tag>账期 {data.days} 天</Tag>
              {data.total.overdue > 0 && <Tag color="error">逾期 {money(data.total.overdue)} 元</Tag>}
            </Space>
          )}
          {active === 'summary' && (
            <Table<Summary>
              rowKey="party"
              pagination={paging}
              dataSource={summary}
              scroll={{ x: 1740 }}
              columns={[
                {
                  title: '客户',
                  fixed: 'start',
                  width: 160,
                  render: (_, s) =>
                    s.party ? (
                      <Button
                        type="link"
                        onClick={() => actions.setFilters({ party: s.party, tab: 'tickets' })}
                      >
                        {s.name}
                      </Button>
                    ) : (
                      <strong>合计</strong>
                    ),
                },
                { title: '车次', dataIndex: 'count' },
                ...metrics.map(([key, title, format]) => ({
                  title,
                  dataIndex: key,
                  render: (v: number) => format(v),
                })),
              ]}
            />
          )}
          {active === 'tickets' && (
            <Table<Ticket>
              rowKey="id"
              pagination={paging}
              dataSource={data.tickets}
              scroll={{ x: 1160 }}
              columns={[
                { title: '客户', dataIndex: 'name' },
                ...columns,
                {
                  title: '结算状态',
                  render: (_, t) => (
                    <Tag color={t.overdue ? 'error' : 'default'}>
                      {status[t.state]}
                      {t.overdue ? ' · 逾期' : ''}
                    </Tag>
                  ),
                },
                {
                  title: '凭证',
                  render: (_, t) =>
                    t.paymentId ? <Button onClick={() => set(t.paymentId)}>{t.paymentId}</Button> : '—',
                },
              ]}
            />
          )}
          {active === 'payments' && (
            <Table<Payment>
              rowKey="id"
              pagination={paging}
              dataSource={data.payments}
              scroll={{ x: 900 }}
              columns={[
                { title: '凭证号', dataIndex: 'id' },
                { title: '客户', dataIndex: 'name' },
                {
                  title: '提交时间',
                  dataIndex: 'createdAt',
                  render: (s: string) => dayjs(s).format('YYYY-MM-DD HH:mm'),
                },
                { title: '车次', render: (_, r) => r.lines.length },
                {
                  title: '金额（元）',
                  render: (_, r) => money(r.transfers.reduce((sum, t) => sum + t.amount, 0)),
                },
                { title: '状态', render: (_, r) => status[r.state] + (r.changed ? ' · 磅单已变化' : '') },
                { title: '操作', render: (_, r) => <Button onClick={() => set(r.id)}>查看凭证</Button> },
              ]}
            />
          )}
          {active === 'accounts' && <Accounts data={data} run={m.mutate} busy={busy} />}
          {active === 'start' && <Opening run={m.mutate} busy={busy} />}
          <Drawer
            open={!!p}
            onClose={() => set(undefined)}
            title={'付款凭证 ' + (p?.id ?? '')}
            size="large"
            destroyOnHidden
          >
            {p && (
              <Review key={p.id + p.state} p={p} finance={data.access.finance} run={m.mutate} busy={busy} />
            )}
          </Drawer>
        </>
      )}
    </>
  );
}
