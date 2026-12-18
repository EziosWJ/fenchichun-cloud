import { useState } from 'react';
import { App, Button, Card, Input, Select, Space, Statistic, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import { Download, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { paths } from '../../config/paths';
import { downloadReceiptsExcel, ledger, receipts } from '../../features/settlement/api';
import { money, tons } from '../../features/settlement/format';
import type { ReceiptItem } from '../../features/settlement/types';
import { formatBeijingTime } from '../../features/weighbridge/time';
import { useListDraft } from '../../hooks/useListDraft';
import { useListUrlState } from '../../hooks/useListUrlState';
import { getApiErrorMessage } from '../../lib/api/errors';
import { DateRangeShortcuts } from './components/DateRangeShortcuts';
import styles from './settlement.module.css';

const config = {
  filters: {
    from: 'date',
    to: 'date',
    party: 'text',
    account: 'text',
  },
  sortKeys: [],
  pageSizeOptions: [10, 20, 50, 100],
  defaultPageSize: 20,
} as const;

export default function SettlementReceiptsPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const { state, actions } = useListUrlState(config);
  const { from, to, party, account } = state.filters;
  const { draft, setKeyword } = useListDraft(state.keyword, state.filters);
  const [exporting, setExporting] = useState(false);

  const receiptsQuery = useQuery({
    queryKey: ['dg-receipts', from ?? '', to ?? '', party ?? '', account ?? '', state.keyword],
    queryFn: () =>
      receipts({
        from,
        to,
        party,
        account,
        serial: state.keyword || undefined,
      }),
    retry: false,
  });

  const partiesQuery = useQuery({
    queryKey: ['dg-ledger-parties'],
    queryFn: () => ledger({}),
    staleTime: 60_000,
    retry: false,
  });

  const data = receiptsQuery.data;

  async function handleExport() {
    setExporting(true);
    try {
      await downloadReceiptsExcel({
        from,
        to,
        party,
        account,
        serial: state.keyword || undefined,
      });
    } catch (err) {
      void message.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  const columns: ColumnsType<ReceiptItem> = [
    { title: '实际到账日', dataIndex: 'received', width: 120 },
    {
      title: '银行流水号',
      dataIndex: 'serial',
      width: 210,
      render: (v: string) => <span className="monoCode">{v}</span>,
    },
    {
      title: '收款账户标识',
      dataIndex: 'account',
      width: 140,
      render: (v: string) => <Tag>{v}</Tag>,
    },
    { title: '客户', dataIndex: 'name', width: 170 },
    {
      title: '到账金额（元）',
      dataIndex: 'amount',
      align: 'right',
      width: 140,
      render: (v: number) => <strong>¥{money(v)}</strong>,
    },
    {
      title: '关联凭证',
      dataIndex: 'paymentId',
      width: 110,
      render: (id: number) => (
        <Button
          type="link"
          size="small"
          onClick={() => navigate(`${paths.grainSettlementPayments}?paymentId=${id}`)}
        >
          #{id}
        </Button>
      ),
    },
    {
      title: '关联磅单',
      width: 150,
      render: (_, r) => `${r.ticketCount} 车 · ${tons(r.totalKg)} 吨`,
    },
    {
      title: '核销确认人',
      dataIndex: 'confirmedBy',
      width: 120,
      render: (v?: string) => v || '—',
    },
    {
      title: '核销确认时间',
      dataIndex: 'confirmedAt',
      width: 160,
      render: (v?: string) => formatBeijingTime(v),
    },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="实收流水"
        extra={
          <Space>
            <Button
              icon={<RefreshCw size={15} />}
              loading={receiptsQuery.isFetching}
              onClick={() => void receiptsQuery.refetch()}
            >
              刷新
            </Button>
            <Button
              icon={<Download size={15} />}
              disabled={!data || receiptsQuery.isFetching}
              loading={exporting}
              onClick={() => void handleExport()}
            >
              导出实收流水 (.xlsx)
            </Button>
          </Space>
        }
      />

      {data && (
        <div className={styles.accountCards}>
          <Card
            size="small"
            className={styles.kpiCard}
            onClick={() => actions.setFilter('account', undefined)}
          >
            <Statistic
              title={`筛选实收合计 (${data.totalCount} 笔)`}
              value={money(data.totalAmount)}
              prefix="¥"
              styles={{ content: { color: 'var(--ant-color-success)' } }}
            />
          </Card>
          {data.byAccount.map((acc) => (
            <Card
              key={acc.account}
              size="small"
              className={styles.kpiCard}
              style={
                account === acc.account
                  ? { borderColor: 'var(--ant-color-primary)' }
                  : undefined
              }
              onClick={() =>
                actions.setFilter('account', account === acc.account ? undefined : acc.account)
              }
            >
              <Statistic
                title={`${acc.account} (${acc.count} 笔)`}
                value={money(acc.totalAmount)}
                prefix="¥"
              />
            </Card>
          ))}
        </div>
      )}

      <div className="filterCard">
        <Space wrap size="middle">
          <DateRangeShortcuts
            from={from}
            to={to}
            mode="calendar"
            onChange={(nextFrom, nextTo) => actions.setFilters({ from: nextFrom, to: nextTo })}
          />
          <Select
            allowClear
            placeholder="全部收款账户"
            style={{ width: 170 }}
            value={account}
            onChange={(v) => actions.setFilter('account', v)}
            options={(data?.accounts ?? []).map((a) => ({ value: a, label: a }))}
          />
          <Select
            allowClear
            placeholder="全部客户"
            showSearch={{ optionFilterProp: 'label' }}
            popupMatchSelectWidth={300}
            className={styles.customerSelect}
            value={party}
            onChange={(v) => actions.setFilter('party', v)}
            options={(partiesQuery.data?.parties ?? []).map((r) => ({
              value: r.code,
              label: `${r.name} · ${r.code}`,
            }))}
          />
          <Input.Search
            allowClear
            placeholder="银行流水号"
            style={{ width: 220 }}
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
        isLoading={receiptsQuery.isLoading}
        isError={receiptsQuery.isError}
        error={receiptsQuery.error}
        onRetry={() => void receiptsQuery.refetch()}
        isEmpty={Boolean(data) && data!.items.length === 0}
        emptyDescription="暂无实收银行流水"
      >
        <Table<ReceiptItem>
          rowKey="transferId"
          columns={columns}
          dataSource={data?.items ?? []}
          loading={receiptsQuery.isFetching}
          scroll={{ x: 1260 }}
          pagination={{
            current: state.page,
            pageSize: state.pageSize,
            pageSizeOptions: [10, 20, 50, 100],
            showSizeChanger: true,
            onChange: actions.setPage,
          }}
        />
      </QueryState>
    </div>
  );
}
