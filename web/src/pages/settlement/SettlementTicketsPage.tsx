import { useMemo, useState } from 'react';
import { App, Button, Input, Select, Space, Switch, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { paths } from '../../config/paths';
import { downloadTicketsExcel, ledger } from '../../features/settlement/api';
import { money, status, statusColor, tons } from '../../features/settlement/format';
import type { Ticket } from '../../features/settlement/types';
import { useListDraft } from '../../hooks/useListDraft';
import { useListUrlState } from '../../hooks/useListUrlState';
import { getApiErrorMessage } from '../../lib/api/errors';
import { collectMenuPaths } from '../../lib/menus';
import { useAuthStore } from '../../stores/useAuthStore';
import { DateRangeShortcuts } from './components/DateRangeShortcuts';
import { SettlementStatusBanners } from './components/SettlementStatusBanners';
import { StatementDrawer, type StatementTarget } from './components/StatementDrawer';
import styles from './settlement.module.css';

const config = {
  filters: {
    party: 'text',
    from: 'date',
    to: 'date',
    state: ['unpriced', 'open', 'pending', 'paid'],
    overdue: ['true'],
    site: 'text',
  },
  sortKeys: [],
  pageSizeOptions: [10, 20, 50, 100],
  defaultPageSize: 20,
} as const;

const STATE_OPTIONS = [
  { value: 'unpriced', label: '待定价' },
  { value: 'open', label: '待付款' },
  { value: 'pending', label: '待确认' },
  { value: 'paid', label: '已结清' },
];

export default function SettlementTicketsPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const menus = useAuthStore((s) => s.menus);
  const menuPaths = useMemo(() => collectMenuPaths(menus), [menus]);
  const canPayments = menuPaths.has(paths.grainSettlementPayments);

  const { state, actions } = useListUrlState(config);
  const { party, from, to, state: ticketState, overdue, site } = state.filters;
  const { draft, setKeyword } = useListDraft(state.keyword, state.filters);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [statementTarget, setStatementTarget] = useState<StatementTarget | null>(null);
  const [exporting, setExporting] = useState(false);

  const q = useQuery({
    queryKey: ['dg-ledger', party ?? '', from ?? '', to ?? ''],
    queryFn: () => ledger({ party, from, to }),
    retry: false,
  });

  const data = q.data;

  const siteOptions = useMemo(() => {
    const sites = new Set<string>();
    (data?.tickets ?? []).forEach((t) => {
      if (t.site) sites.add(t.site);
    });
    return Array.from(sites)
      .sort()
      .map((s) => ({ value: s, label: s }));
  }, [data?.tickets]);

  const filteredTickets = useMemo(() => {
    const kw = state.keyword.trim().toLowerCase();
    return (data?.tickets ?? []).filter((t) => {
      if (ticketState && t.state !== ticketState) return false;
      if (overdue === 'true' && !t.overdue) return false;
      if (site && t.site !== site) return false;
      if (kw && !t.plate.toLowerCase().includes(kw) && !t.number.toLowerCase().includes(kw)) {
        return false;
      }
      return true;
    });
  }, [data?.tickets, ticketState, overdue, site, state.keyword]);

  const filteredTotals = useMemo(
    () =>
      filteredTickets.reduce(
        (acc, t) => ({
          count: acc.count + 1,
          kg: acc.kg + t.kg,
          amount: acc.amount + t.amount,
        }),
        { count: 0, kg: 0, amount: 0 },
      ),
    [filteredTickets],
  );

  const selectedTickets = useMemo(() => {
    const idSet = new Set(selectedIds);
    return filteredTickets.filter((t) => t.state === 'open' && idSet.has(t.id));
  }, [filteredTickets, selectedIds]);

  const selectedParties = useMemo(
    () => new Set(selectedTickets.map((t) => t.party)),
    [selectedTickets],
  );

  function handleOpenStatement() {
    if (selectedTickets.length === 0) return;
    if (selectedParties.size !== 1) {
      void message.warning('请选择同一客户的磅单生成对账单');
      return;
    }
    const first = selectedTickets[0];
    setStatementTarget({
      party: first.party,
      partyName: first.name,
      from,
      to,
      tickets: selectedTickets,
      explicitIds: selectedTickets.map((t) => t.id),
    });
  }

  async function handleExport() {
    setExporting(true);
    try {
      await downloadTicketsExcel({
        party,
        from,
        to,
        state: ticketState,
        overdue,
        site,
        keyword: state.keyword || undefined,
      });
    } catch (err) {
      void message.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  const columns: ColumnsType<Ticket> = [
    { title: '业务日', dataIndex: 'day', width: 110 },
    { title: '厂区', dataIndex: 'site', width: 90 },
    { title: '客户', dataIndex: 'name', width: 160 },
    {
      title: '磅单号',
      dataIndex: 'number',
      width: 170,
      render: (v: string) => <span className="monoCode">{v}</span>,
    },
    {
      title: '车牌',
      dataIndex: 'plate',
      width: 110,
      render: (v: string) => <span className="plateBadge">{v}</span>,
    },
    { title: '净重（吨）', dataIndex: 'kg', align: 'right', width: 110, render: tons },
    {
      title: '单价（元/吨）',
      dataIndex: 'cents',
      align: 'right',
      width: 120,
      render: (n: number) => (n ? money(n) : '—'),
    },
    {
      title: '金额（元）',
      dataIndex: 'amount',
      align: 'right',
      width: 120,
      render: (n: number) => (n ? money(n) : '—'),
    },
    {
      title: '结算状态',
      width: 140,
      render: (_, t) => (
        <Tag color={t.overdue ? 'error' : statusColor[t.state]}>
          {status[t.state] ?? t.state}
          {t.overdue ? ' · 逾期' : ''}
        </Tag>
      ),
    },
    {
      title: '关联凭证',
      width: 110,
      render: (_, t) =>
        t.paymentId ? (
          canPayments ? (
            <Button
              type="link"
              size="small"
              onClick={() => navigate(`${paths.grainSettlementPayments}?paymentId=${t.paymentId}`)}
            >
              #{t.paymentId}
            </Button>
          ) : (
            <span className="monoCode">#{t.paymentId}</span>
          )
        ) : (
          '—'
        ),
    },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="结算磅单"
        extra={
          <Space>
            <Button
              icon={<FileSpreadsheet size={15} />}
              disabled={selectedTickets.length === 0}
              onClick={handleOpenStatement}
            >
              生成对账单 ({selectedTickets.length})
            </Button>
            <Button icon={<RefreshCw size={15} />} loading={q.isFetching} onClick={() => void q.refetch()}>
              刷新
            </Button>
            <Button
              icon={<Download size={15} />}
              disabled={!data || q.isFetching}
              loading={exporting}
              onClick={() => void handleExport()}
            >
              导出明细 (.xlsx)
            </Button>
          </Space>
        }
      />

      {data && <SettlementStatusBanners data={data} />}

      <div className="filterCard">
        <Space wrap size="middle">
          <DateRangeShortcuts
            from={from}
            to={to}
            onChange={(nextFrom, nextTo) => {
              setSelectedIds([]);
              actions.setFilters({ from: nextFrom, to: nextTo });
            }}
          />
          <Select
            allowClear
            placeholder="全部客户"
            showSearch={{ optionFilterProp: 'label' }}
            popupMatchSelectWidth={300}
            className={styles.customerSelect}
            value={party}
            onChange={(v) => {
              setSelectedIds([]);
              actions.setFilter('party', v);
            }}
            options={(data?.parties ?? []).map((r) => ({ value: r.code, label: `${r.name} · ${r.code}` }))}
          />
          <Select
            allowClear
            placeholder="全部状态"
            style={{ width: 130 }}
            value={ticketState}
            onChange={(v) => {
              setSelectedIds([]);
              actions.setFilter('state', v);
            }}
            options={STATE_OPTIONS}
          />
          <Select
            allowClear
            placeholder="全部厂区"
            style={{ width: 130 }}
            value={site}
            onChange={(v) => {
              setSelectedIds([]);
              actions.setFilter('site', v);
            }}
            options={siteOptions}
          />
          <Input.Search
            allowClear
            placeholder="车牌或磅单号"
            style={{ width: 200 }}
            value={draft.keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              if (!e.target.value) actions.setKeyword('');
            }}
            onSearch={(v) => {
              setSelectedIds([]);
              actions.setKeyword(v);
            }}
          />
          <Space size="small">
            <span>仅看逾期</span>
            <Switch
              checked={overdue === 'true'}
              onChange={(checked) => {
                setSelectedIds([]);
                actions.setFilter('overdue', checked ? 'true' : undefined);
              }}
            />
          </Space>
          <Button
            onClick={() => {
              setSelectedIds([]);
              actions.reset();
            }}
          >
            重置
          </Button>
        </Space>
      </div>

      {data && (
        <div className={styles.subtotalBar}>
          <span>当前筛选：<strong>{filteredTotals.count}</strong> 车</span>
          <span>净重：<strong>{tons(filteredTotals.kg)}</strong> 吨</span>
          <span>应收金额：<strong>¥{money(filteredTotals.amount)}</strong> 元</span>
          {selectedTickets.length > 0 && selectedParties.size > 1 && (
            <Tag color="warning">已跨 {selectedParties.size} 家客户，生成对账单需选同一客户</Tag>
          )}
        </div>
      )}

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        onRetry={() => void q.refetch()}
        isEmpty={Boolean(data) && filteredTickets.length === 0}
        emptyDescription="暂无符合条件的磅单"
      >
        <Table<Ticket>
          rowKey="id"
          columns={columns}
          dataSource={filteredTickets}
          loading={q.isFetching}
          scroll={{ x: 1260 }}
          rowSelection={{
            selectedRowKeys: selectedTickets.map((t) => t.id),
            getCheckboxProps: (record) => ({ disabled: record.state !== 'open' }),
            onChange: (keys) => setSelectedIds(keys.map(Number)),
          }}
          pagination={{
            current: state.page,
            pageSize: state.pageSize,
            pageSizeOptions: [10, 20, 50, 100],
            showSizeChanger: true,
            onChange: actions.setPage,
          }}
        />
      </QueryState>

      <StatementDrawer
        target={statementTarget}
        onRefresh={() => void q.refetch()}
        onClose={() => setStatementTarget(null)}
      />
    </div>
  );
}
