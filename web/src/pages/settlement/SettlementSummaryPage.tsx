import { useMemo, useState } from 'react';
import { App, Button, Card, Select, Space, Statistic, Table, Tag } from 'antd';
import type { ColumnsType, TableProps } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import { Download, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { paths } from '../../config/paths';
import { downloadSummaryExcel, ledger } from '../../features/settlement/api';
import { money, tons } from '../../features/settlement/format';
import { isPaymentTodo } from '../../features/settlement/payments';
import type { Summary } from '../../features/settlement/types';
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
  },
  sortKeys: ['overdue', 'open', 'pending', 'paid', 'received', 'kg'],
  pageSizeOptions: [10, 20, 50, 100],
  defaultPageSize: 20,
} as const;

export default function SettlementSummaryPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const menus = useAuthStore((s) => s.menus);
  const menuPaths = useMemo(() => collectMenuPaths(menus), [menus]);
  const { state, actions } = useListUrlState(config);
  const { party, from, to } = state.filters;
  const [statementTarget, setStatementTarget] = useState<StatementTarget | null>(null);
  const [exporting, setExporting] = useState(false);

  const q = useQuery({
    queryKey: ['dg-ledger', party ?? '', from ?? '', to ?? ''],
    queryFn: () => ledger({ party, from, to }),
    retry: false,
  });

  const data = q.data;
  const sortedSummary = useMemo(() => {
    const list = [...(data?.summary ?? [])];
    const key = state.sortBy as keyof Summary | undefined;
    const order = state.sortOrder;
    if (!key || !order) return list;
    const factor = order === 'asc' ? 1 : -1;
    return list.sort((a, b) => (Number(a[key]) - Number(b[key])) * factor);
  }, [data?.summary, state.sortBy, state.sortOrder]);

  const todoPaymentsCount = useMemo(
    () => data?.todoPaymentsCount ?? (data?.payments ?? []).filter(isPaymentTodo).length,
    [data?.todoPaymentsCount, data?.payments],
  );
  const unpricedCount = useMemo(
    () => data?.unpricedCount ?? (data?.tickets ?? []).filter((t) => t.state === 'unpriced').length,
    [data?.unpricedCount, data?.tickets],
  );

  function drillUrl(targetPath: string, extra: Record<string, string | undefined>) {
    const search = new URLSearchParams();
    Object.entries({ party, from, to, ...extra }).forEach(([k, v]) => {
      if (v) search.set(k, v);
    });
    const qs = search.toString();
    return qs ? `${targetPath}?${qs}` : targetPath;
  }

  function goTickets(extra: Record<string, string | undefined>) {
    if (!menuPaths.has(paths.grainSettlementTickets)) return;
    navigate(drillUrl(paths.grainSettlementTickets, extra));
  }

  function openStatement(s: Summary) {
    if (!data) return;
    const openTickets = data.tickets.filter((t) => t.party === s.party && t.state === 'open');
    setStatementTarget({
      party: s.party,
      partyName: s.name,
      from,
      to,
      tickets: openTickets,
    });
  }

  async function handleExport() {
    setExporting(true);
    try {
      await downloadSummaryExcel({ party, from, to });
    } catch (err) {
      void message.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  const handleTableChange: TableProps<Summary>['onChange'] = (pagination, _, sorter) => {
    const single = Array.isArray(sorter) ? sorter[0] : sorter;
    if (single && single.field && single.order) {
      const nextOrder = single.order === 'ascend' ? 'asc' : 'desc';
      if (String(single.field) !== state.sortBy || nextOrder !== state.sortOrder) {
        actions.setSort(String(single.field), nextOrder);
        return;
      }
    } else if (state.sortBy) {
      actions.setSort(undefined, undefined);
      return;
    }
    if (pagination.current && (pagination.current !== state.page || pagination.pageSize !== state.pageSize)) {
      actions.setPage(pagination.current, pagination.pageSize);
    }
  };

  const sortOrderOf = (key: string) =>
    state.sortBy === key ? (state.sortOrder === 'asc' ? 'ascend' : 'descend') : null;

  const columns: ColumnsType<Summary> = [
    {
      title: '客户',
      fixed: 'start',
      width: 170,
      render: (_, s) => (
        <Button type="link" style={{ padding: 0 }} onClick={() => goTickets({ party: s.party })}>
          {s.name}
        </Button>
      ),
    },
    { title: '车次', dataIndex: 'count', align: 'right', width: 80 },
    {
      title: '总吨数（吨）',
      dataIndex: 'kg',
      align: 'right',
      width: 120,
      sorter: true,
      sortOrder: sortOrderOf('kg'),
      render: tons,
    },
    {
      title: '待定价（吨）',
      dataIndex: 'unpriced',
      align: 'right',
      width: 120,
      render: (v: number, s) =>
        v > 0 ? (
          <Button type="link" style={{ padding: 0 }} onClick={() => goTickets({ party: s.party, state: 'unpriced' })}>
            {tons(v)}
          </Button>
        ) : (
          tons(v)
        ),
    },
    {
      title: '待付（吨 / 元）',
      dataIndex: 'open',
      align: 'right',
      width: 165,
      sorter: true,
      sortOrder: sortOrderOf('open'),
      render: (_, s) =>
        s.open > 0 || s.openKg > 0 ? (
          <Button type="link" style={{ padding: 0 }} onClick={() => goTickets({ party: s.party, state: 'open' })}>
            {tons(s.openKg)} / ¥{money(s.open)}
          </Button>
        ) : (
          '0.000 / ¥0.00'
        ),
    },
    {
      title: '逾期（吨 / 元）',
      dataIndex: 'overdue',
      align: 'right',
      width: 165,
      sorter: true,
      sortOrder: sortOrderOf('overdue'),
      render: (_, s) =>
        s.overdue > 0 ? (
          <Button
            type="link"
            danger
            style={{ padding: 0 }}
            onClick={() => goTickets({ party: s.party, overdue: 'true' })}
          >
            {tons(s.overdueKg)} / ¥{money(s.overdue)}
          </Button>
        ) : (
          '0.000 / ¥0.00'
        ),
    },
    {
      title: '待确认（吨 / 元）',
      dataIndex: 'pending',
      align: 'right',
      width: 165,
      sorter: true,
      sortOrder: sortOrderOf('pending'),
      render: (_, s) => `${tons(s.pendingKg)} / ¥${money(s.pending)}`,
    },
    {
      title: '结清（吨 / 元）',
      dataIndex: 'paid',
      align: 'right',
      width: 165,
      sorter: true,
      sortOrder: sortOrderOf('paid'),
      render: (_, s) => `${tons(s.paidKg)} / ¥${money(s.paid)}`,
    },
    {
      title: '实际到账（元）',
      dataIndex: 'received',
      align: 'right',
      width: 140,
      sorter: true,
      sortOrder: sortOrderOf('received'),
      render: (v: number) => <strong>¥{money(v)}</strong>,
    },
    {
      title: '操作',
      fixed: 'end',
      width: 110,
      render: (_, s) => (
        <Button size="small" disabled={s.open <= 0} onClick={() => openStatement(s)}>
          对账单
        </Button>
      ),
    },
  ];

  const total = data?.total;

  return (
    <div className="pageStack">
      <PageHeader
        title="客户账务汇总"
        extra={
          <Space>
            <Button icon={<RefreshCw size={15} />} loading={q.isFetching} onClick={() => void q.refetch()}>
              刷新
            </Button>
            <Button
              icon={<Download size={15} />}
              disabled={!data || q.isFetching}
              loading={exporting}
              onClick={() => void handleExport()}
            >
              导出汇总 (.xlsx)
            </Button>
          </Space>
        }
      />

      {data && <SettlementStatusBanners data={data} showUnpricedBanner />}

      {data && total && (
        <div className={styles.kpiGrid}>
          <Card size="small" className={styles.kpiCard} onClick={() => goTickets({ state: 'open' })}>
            <Statistic title="待付应收 (元)" value={money(total.open)} prefix="¥" />
          </Card>
          <Card size="small" className={styles.kpiCard} onClick={() => goTickets({ overdue: 'true' })}>
            <Statistic
              title="逾期金额 (元)"
              value={money(total.overdue)}
              prefix="¥"
              styles={total.overdue > 0 ? { content: { color: 'var(--ant-color-error)' } } : undefined}
            />
          </Card>
          <Card
            size="small"
            className={styles.kpiCard}
            onClick={() =>
              menuPaths.has(paths.grainSettlementPayments) &&
              navigate(drillUrl(paths.grainSettlementPayments, { tab: 'todo' }))
            }
          >
            <Statistic title="待确认凭证 (笔)" value={todoPaymentsCount} />
          </Card>
          <Card size="small" className={styles.kpiCard} onClick={() => goTickets({ state: 'unpriced' })}>
            <Statistic title="待定价 (车)" value={unpricedCount} />
          </Card>
          <Card
            size="small"
            className={styles.kpiCard}
            onClick={() => {
              if (menuPaths.has(paths.grainSettlementReceipts)) {
                navigate(drillUrl(paths.grainSettlementReceipts, {}));
              } else if (menuPaths.has(paths.grainSettlementPayments)) {
                navigate(drillUrl(paths.grainSettlementPayments, { tab: 'received' }));
              }
            }}
          >
            <Statistic
              title="区间实收 (元)"
              value={money(total.received)}
              prefix="¥"
              styles={{ content: { color: 'var(--ant-color-success)' } }}
            />
          </Card>
          <Card size="small" className={styles.kpiCard} onClick={() => goTickets({})}>
            <Statistic title="出库总吨数 (吨)" value={tons(total.kg)} suffix={`(${total.count}车)`} />
          </Card>
        </div>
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
          <Button onClick={() => actions.reset()}>重置</Button>
          {data && <Tag>账期 {data.days} 天</Tag>}
        </Space>
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        onRetry={() => void q.refetch()}
        isEmpty={Boolean(data) && sortedSummary.length === 0}
        emptyDescription="暂无客户账务记录"
      >
        <Table<Summary>
          rowKey="party"
          columns={columns}
          dataSource={sortedSummary}
          loading={q.isFetching}
          scroll={{ x: 1450 }}
          onChange={handleTableChange}
          onRow={(row) => ({
            onClick: (event) => {
              if ((event.target as HTMLElement).closest('button, a, input')) return;
              if (row.open > 0) openStatement(row);
            },
            style: { cursor: row.open > 0 ? 'pointer' : undefined },
          })}
          pagination={{
            current: state.page,
            pageSize: state.pageSize,
            pageSizeOptions: [10, 20, 50, 100],
            showSizeChanger: true,
          }}
          summary={() =>
            total ? (
              <Table.Summary fixed="top">
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0}><strong>合计</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right"><strong>{total.count}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={2} align="right"><strong>{tons(total.kg)}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={3} align="right"><strong>{tons(total.unpriced)}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={4} align="right">
                    <strong>{tons(total.openKg)} / ¥{money(total.open)}</strong>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={5} align="right">
                    <strong>{tons(total.overdueKg)} / ¥{money(total.overdue)}</strong>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={6} align="right">
                    <strong>{tons(total.pendingKg)} / ¥{money(total.pending)}</strong>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={7} align="right">
                    <strong>{tons(total.paidKg)} / ¥{money(total.paid)}</strong>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={8} align="right">
                    <strong>¥{money(total.received)}</strong>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={9} />
                </Table.Summary.Row>
              </Table.Summary>
            ) : null
          }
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
