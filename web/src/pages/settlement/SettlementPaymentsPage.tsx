import { useMemo, useRef, useState } from 'react';
import { App, Badge, Button, Input, Select, Space, Switch, Table, Tabs, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { execute, invalidateSettlementQueries, ledger } from '../../features/settlement/api';
import { money, statusColor } from '../../features/settlement/format';
import {
  countPaymentsByTab,
  derivePaymentCapabilities,
  filterPaymentsByTab,
  isPaymentReceived,
  isPaymentTodo,
  normalizePaymentTab,
  paymentStatusLabel,
  paymentTotal,
} from '../../features/settlement/payments';
import type { Payment } from '../../features/settlement/types';
import { formatBeijingTime } from '../../features/weighbridge/time';
import { useListDraft } from '../../hooks/useListDraft';
import { useListUrlState } from '../../hooks/useListUrlState';
import { getApiErrorMessage } from '../../lib/api/errors';
import { DateRangeShortcuts } from './components/DateRangeShortcuts';
import { PaymentReviewDrawer } from './components/PaymentReviewDrawer';
import { SettlementStatusBanners } from './components/SettlementStatusBanners';
import styles from './settlement.module.css';

const config = {
  filters: {
    party: 'text',
    from: 'date',
    to: 'date',
    tab: ['todo', 'received', 'closed', 'all', 'paid', 'submitted', 'review', 'confirmed'],
    changed: ['true'],
    paymentId: 'text',
  },
  sortKeys: [],
  pageSizeOptions: [10, 20, 50, 100],
  defaultPageSize: 20,
} as const;

export default function SettlementPaymentsPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { state, actions } = useListUrlState(config);
  const { party, from, to, tab, changed, paymentId } = state.filters;
  const [selectedId, setSelectedId] = useState<number>();
  const drawerVersionRef = useRef(0);
  const { draft, setKeyword } = useListDraft(state.keyword, state.filters);

  const q = useQuery({
    queryKey: ['dg-ledger', party ?? '', from ?? '', to ?? ''],
    queryFn: () => ledger({ party, from, to }),
    retry: false,
  });

  const data = q.data;
  const capabilities = useMemo(() => derivePaymentCapabilities(data?.access), [data?.access]);
  const activeTab = normalizePaymentTab(tab) ?? (capabilities.canConfirm ? 'todo' : 'all');

  const counts = useMemo(() => countPaymentsByTab(data?.payments ?? []), [data?.payments]);

  const filteredPayments = useMemo(() => {
    const byTab = filterPaymentsByTab(data?.payments ?? [], activeTab);
    const kw = state.keyword.trim();
    const filtered = byTab.filter((p) => {
      if (changed === 'true' && !p.changed) return false;
      if (kw && String(p.id) !== kw && !String(p.id).includes(kw)) return false;
      return true;
    });
    if (activeTab === 'todo') {
      return [...filtered].sort((a, b) => Number(b.changed) - Number(a.changed) || b.id - a.id);
    }
    return filtered;
  }, [data?.payments, activeTab, changed, state.keyword]);

  const urlPaymentId = paymentId ? Number(paymentId) : undefined;
  const activePaymentId = selectedId ?? (urlPaymentId && Number.isFinite(urlPaymentId) ? urlPaymentId : undefined);
  const activePayment = useMemo(
    () => (activePaymentId ? (data?.payments.find((p) => p.id === activePaymentId) ?? null) : null),
    [data?.payments, activePaymentId],
  );

  const nextTodoPayment = useMemo(() => {
    const todos = (data?.payments ?? []).filter(
      (p) => isPaymentTodo(p) && p.id !== activePayment?.id,
    );
    return todos[0] ?? null;
  }, [data?.payments, activePayment?.id]);

  function selectPayment(id: number | undefined) {
    drawerVersionRef.current += 1;
    setSelectedId(id);
  }

  function closeDrawer() {
    drawerVersionRef.current += 1;
    setSelectedId(undefined);
    if (paymentId) actions.setFilter('paymentId', undefined);
  }

  const m = useMutation({
    mutationFn: async (input: Record<string, unknown>) => {
      const version = drawerVersionRef.current;
      const paymentIdNum = Number(input.paymentId);
      await execute(input);
      return { version, action: String(input.action ?? ''), paymentId: paymentIdNum };
    },
    onSuccess: async ({ version, action, paymentId: mutatedId }) => {
      await invalidateSettlementQueries(queryClient);
      const refetched = await q.refetch();
      void message.success(action === 'confirm' ? '已确认收款' : '操作成功');
      if (drawerVersionRef.current !== version) return;
      if (action === 'confirm' || action === 'return') {
        const nextList = refetched.data?.payments ?? [];
        const nextTodo = nextList.find((item) => isPaymentTodo(item) && item.id !== mutatedId);
        if (nextTodo) {
          setSelectedId(nextTodo.id);
        } else {
          setSelectedId(undefined);
          if (paymentId) actions.setFilter('paymentId', undefined);
        }
      }
    },
    onError: (err) => void message.error(getApiErrorMessage(err)),
  });

  const busy = m.isPending || q.isFetching;

  const columns: ColumnsType<Payment> = [
    {
      title: '凭证号',
      dataIndex: 'id',
      width: 100,
      render: (id: number) => <span className="monoCode">#{id}</span>,
    },
    { title: '客户', dataIndex: 'name', width: 170 },
    {
      title: '提交人',
      dataIndex: 'submittedByName',
      width: 110,
      render: (v?: string) => v || '—',
    },
    {
      title: '提交时间',
      dataIndex: 'createdAt',
      width: 160,
      render: (s: string) => formatBeijingTime(s),
    },
    { title: '车次', width: 72, align: 'right', render: (_, r) => r.lines.length },
    {
      title: '应收金额（元）',
      align: 'right',
      width: 140,
      render: (_, r) => <strong>¥{money(paymentTotal(r))}</strong>,
    },
    {
      title: '确认信息',
      width: 190,
      render: (_, r) => {
        if (!isPaymentReceived(r) || (!r.confirmedByName && !r.confirmedAt)) return '—';
        const parts = [r.confirmedByName, r.confirmedAt ? formatBeijingTime(r.confirmedAt) : ''].filter(Boolean);
        return parts.join(' · ');
      },
    },
    {
      title: '状态',
      width: 170,
      render: (_, r) => (
        <Space size={4}>
          <Tag color={statusColor[r.state]}>{paymentStatusLabel(r.state)}</Tag>
          {r.changed && <Tag color="error">磅单已变化</Tag>}
        </Space>
      ),
    },
    {
      title: '操作',
      width: 110,
      fixed: 'end',
      render: (_, r) => (
        <Button
          type={capabilities.canConfirm && isPaymentTodo(r) ? 'primary' : 'default'}
          size="small"
          onClick={() => selectPayment(r.id)}
        >
          {capabilities.canConfirm && isPaymentTodo(r) ? '确认收款' : '查看'}
        </Button>
      ),
    },
  ];

  const tabItems = [
    {
      key: 'todo',
      label: (
        <Space size={6}>
          <span>待确认</span>
          {counts.todo > 0 && <Badge count={counts.todo} size="small" />}
        </Space>
      ),
    },
    { key: 'received', label: `已收款 (${counts.received})` },
    { key: 'closed', label: `已退回/撤回 (${counts.closed})` },
    { key: 'all', label: `全部 (${counts.all})` },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="收款确认"
        extra={
          <Button icon={<RefreshCw size={15} />} loading={q.isFetching} onClick={() => void q.refetch()}>
            刷新
          </Button>
        }
      />

      {data && <SettlementStatusBanners data={data} />}

      {data && (
        <Tabs
          activeKey={activeTab}
          onChange={(k) => actions.setFilter('tab', k)}
          items={tabItems}
        />
      )}

      <div className="filterCard">
        <Space wrap size="middle">
          <DateRangeShortcuts
            from={from}
            to={to}
            onChange={(nextFrom, nextTo) => actions.setFilters({ from: nextFrom, to: nextTo })}
          />
          <Select
            allowClear
            placeholder="全部客户"
            showSearch={{ optionFilterProp: 'label' }}
            popupMatchSelectWidth={300}
            className={styles.customerSelect}
            value={party}
            onChange={(v) => actions.setFilter('party', v)}
            options={(data?.parties ?? []).map((r) => ({ value: r.code, label: `${r.name} · ${r.code}` }))}
          />
          <Input.Search
            allowClear
            placeholder="凭证号"
            style={{ width: 160 }}
            value={draft.keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              if (!e.target.value) actions.setKeyword('');
            }}
            onSearch={(v) => actions.setKeyword(v)}
          />
          <Space size="small">
            <span>仅看磅单变化</span>
            <Switch
              checked={changed === 'true'}
              onChange={(checked) => actions.setFilter('changed', checked ? 'true' : undefined)}
            />
          </Space>
          <Button onClick={() => actions.reset()}>重置</Button>
        </Space>
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        onRetry={() => void q.refetch()}
        isEmpty={Boolean(data) && filteredPayments.length === 0}
        emptyDescription="暂无符合条件的付款凭证"
      >
        <Table<Payment>
          rowKey="id"
          columns={columns}
          dataSource={filteredPayments}
          loading={q.isFetching}
          rowClassName={(r) => (r.changed ? styles.changedRow : '')}
          onRow={(row) => ({
            onClick: (event) => {
              if ((event.target as HTMLElement).closest('button, a, input')) return;
              selectPayment(row.id);
            },
            style: { cursor: 'pointer' },
          })}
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

      <PaymentReviewDrawer
        payment={activePayment}
        capabilities={capabilities}
        busy={busy}
        hasNextTodo={Boolean(nextTodoPayment)}
        onNextTodo={nextTodoPayment ? () => selectPayment(nextTodoPayment.id) : undefined}
        onRun={m.mutate}
        onClose={closeDrawer}
      />
    </div>
  );
}
