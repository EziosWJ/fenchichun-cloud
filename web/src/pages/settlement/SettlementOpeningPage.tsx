import { useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Input,
  InputNumber,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { execute, invalidateSettlementQueries, ledger } from '../../features/settlement/api';
import { money, status, statusColor, tons } from '../../features/settlement/format';
import type { Ticket } from '../../features/settlement/types';
import { formatBeijingTime } from '../../features/weighbridge/time';
import { useListDraft } from '../../hooks/useListDraft';
import { useListUrlState } from '../../hooks/useListUrlState';
import { getApiErrorMessage } from '../../lib/api/errors';
import { queryKeys } from '../../lib/queryKeys';
import { SettlementStatusBanners } from './components/SettlementStatusBanners';
import styles from './settlement.module.css';

const baseColumns: ColumnsType<Ticket> = [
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
];

const config = {
  filters: {
    day: 'date',
    party: 'text',
  },
  sortKeys: [],
  pageSizeOptions: [10, 20, 50, 100],
  defaultPageSize: 20,
} as const;

interface PaymentDaysEditorProps {
  days: number;
  canEdit: boolean;
  saving: boolean;
  onSave: (days: number) => Promise<void>;
}

function PaymentDaysEditor({ days, canEdit, saving, onSave }: PaymentDaysEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<number | null>(days);

  const valid = typeof draft === 'number' && Number.isInteger(draft) && draft >= 1 && draft <= 36500;

  async function handleSave() {
    if (!valid || draft === null) return;
    await onSave(draft);
    setEditing(false);
  }

  if (!editing) {
    return (
      <Space size="small">
        <span>{days} 天</span>
        {canEdit && (
          <Button
            size="small"
            type="link"
            style={{ padding: 0 }}
            onClick={() => {
              setDraft(days);
              setEditing(true);
            }}
          >
            修改
          </Button>
        )}
      </Space>
    );
  }

  return (
    <Space size="small">
      <InputNumber
        size="small"
        min={1}
        max={36500}
        precision={0}
        aria-label="付款账期（天）"
        style={{ width: 92 }}
        value={draft}
        onChange={(v) => setDraft(typeof v === 'number' ? v : null)}
        onPressEnter={() => void handleSave()}
      />
      <span>天</span>
      <Button
        size="small"
        type="primary"
        loading={saving}
        disabled={!valid || draft === days}
        onClick={() => void handleSave()}
      >
        保存
      </Button>
      <Button size="small" disabled={saving} onClick={() => setEditing(false)}>
        取消
      </Button>
    </Space>
  );
}

export default function SettlementOpeningPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  const { state, actions } = useListUrlState(config);
  const { day = '', party: partyFilter } = state.filters;
  const { draft, setKeyword } = useListDraft(state.keyword, state.filters);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [editingOpening, setEditingOpening] = useState(false);
  const [editDay, setEditDay] = useState('');

  const mainQuery = useQuery({
    queryKey: ['dg-ledger', '', '', ''],
    queryFn: () => ledger({}),
    retry: false,
  });

  const data = mainQuery.data;
  const started = Boolean(data?.start);
  const canManage = Boolean(data?.access.finance);
  const activeDay = started ? editDay : day;
  const showSelector = Boolean(data) && (!started || editingOpening);

  const historyQuery = useQuery({
    queryKey: ['dg-opening-history', activeDay],
    enabled: showSelector && Boolean(activeDay),
    queryFn: () =>
      ledger({
        history: true,
        to: dayjs(activeDay).subtract(1, 'day').format('YYYY-MM-DD'),
      }),
    retry: false,
  });

  const openingQuery = useQuery({
    queryKey: ['dg-opening-tickets'],
    enabled: Boolean(data) && started,
    queryFn: () => ledger({ opening: true }),
    retry: false,
  });

  const daysMutation = useMutation({
    mutationFn: (days: number) => execute({ action: 'set_days', days }),
    onSuccess: async () => {
      await Promise.all([
        invalidateSettlementQueries(queryClient),
        queryClient.invalidateQueries({ queryKey: queryKeys.configs.all }),
      ]);
      await mainQuery.refetch();
      void message.success('付款账期已更新');
    },
    onError: (err) => void message.error(getApiErrorMessage(err)),
  });

  const startMutation = useMutation({
    mutationFn: (input: Record<string, unknown>) => execute(input),
    onSuccess: async () => {
      setSelectedIds([]);
      await invalidateSettlementQueries(queryClient);
      await mainQuery.refetch();
      void message.success('酒糟结算已启用');
    },
    onError: (err) => void message.error(getApiErrorMessage(err)),
  });

  const updateStartMutation = useMutation({
    mutationFn: (input: Record<string, unknown>) => execute(input),
    onSuccess: async () => {
      setEditingOpening(false);
      setSelectedIds([]);
      await invalidateSettlementQueries(queryClient);
      await Promise.all([mainQuery.refetch(), openingQuery.refetch()]);
      void message.success('启用日与期初已更新');
    },
    onError: (err) => void message.error(getApiErrorMessage(err)),
  });

  const lockedOpeningTickets = useMemo(() => {
    if (!started || !editingOpening || !activeDay) return [];
    return (openingQuery.data?.tickets ?? []).filter(
      (t) => t.day < activeDay && t.paymentId > 0,
    );
  }, [started, editingOpening, activeDay, openingQuery.data?.tickets]);

  const lockedIdSet = useMemo(
    () => new Set(lockedOpeningTickets.map((t) => t.id)),
    [lockedOpeningTickets],
  );

  const candidateTickets = useMemo(() => {
    const rows = historyQuery.data?.tickets ?? [];
    if (lockedOpeningTickets.length === 0) return rows;
    const exists = new Set(rows.map((t) => t.id));
    const extra = lockedOpeningTickets.filter((t) => !exists.has(t.id));
    return extra.length > 0 ? [...extra, ...rows] : rows;
  }, [historyQuery.data?.tickets, lockedOpeningTickets]);

  const candidateMap = useMemo(
    () => new Map(candidateTickets.map((t) => [t.id, t])),
    [candidateTickets],
  );

  const activeSelectedIds = useMemo(() => {
    const next = new Set<number>();
    for (const id of selectedIds) {
      if (candidateMap.has(id)) next.add(id);
    }
    for (const id of lockedIdSet) {
      if (candidateMap.has(id)) next.add(id);
    }
    return Array.from(next);
  }, [selectedIds, candidateMap, lockedIdSet]);

  const filteredCandidates = useMemo(() => {
    const kw = state.keyword.trim().toLowerCase();
    return candidateTickets.filter((t) => {
      if (partyFilter && t.party !== partyFilter) return false;
      if (kw && !t.plate.toLowerCase().includes(kw) && !t.number.toLowerCase().includes(kw)) {
        return false;
      }
      return true;
    });
  }, [candidateTickets, partyFilter, state.keyword]);

  const selectedStats = useMemo(() => {
    const parties = new Set<string>();
    let kg = 0;
    for (const id of activeSelectedIds) {
      const t = candidateMap.get(id);
      if (!t) continue;
      kg += t.kg;
      parties.add(t.party);
    }
    return { count: activeSelectedIds.length, kg, partyCount: parties.size };
  }, [activeSelectedIds, candidateMap]);

  const maxEditDate = useMemo(() => {
    const today = dayjs();
    const maxDay = data?.startInfo?.maxDay;
    if (!maxDay) return today;
    const cap = dayjs(maxDay);
    return cap.isBefore(today, 'day') ? cap : today;
  }, [data?.startInfo?.maxDay]);

  function enterEditOpening() {
    if (!data?.start) return;
    setEditDay(data.start);
    setSelectedIds((openingQuery.data?.tickets ?? []).map((t) => t.id));
    setEditingOpening(true);
  }

  function selectAllFiltered() {
    const next = new Set(activeSelectedIds);
    for (const t of filteredCandidates) next.add(t.id);
    setSelectedIds(Array.from(next));
  }

  function clearFilteredSelection() {
    const drop = new Set(filteredCandidates.map((t) => t.id));
    setSelectedIds(activeSelectedIds.filter((id) => !drop.has(id) || lockedIdSet.has(id)));
  }

  const openingColumns: ColumnsType<Ticket> = [
    ...baseColumns,
    {
      title: '当前状态',
      width: 140,
      render: (_, t) => (
        <Tag color={t.overdue ? 'error' : statusColor[t.state]}>
          {status[t.state] ?? t.state}
          {t.overdue ? ' · 逾期' : ''}
        </Tag>
      ),
    },
  ];

  const daysControl = data ? (
    <PaymentDaysEditor
      days={data.days}
      canEdit={canManage}
      saving={daysMutation.isPending}
      onSave={async (nextDays) => {
        await daysMutation.mutateAsync(nextDays);
      }}
    />
  ) : null;

  const descriptionItems = data
    ? [
        { key: 'day', label: '结算启用日', children: data.startInfo?.day ?? data.start },
        { key: 'by', label: '启用操作人', children: data.startInfo?.startedBy || '—' },
        {
          key: 'at',
          label: '启用时间',
          children: formatBeijingTime(data.startInfo?.startedAt),
        },
        ...(data.startInfo?.updatedAt
          ? [
              {
                key: 'updated',
                label: '最近调整',
                children: `${data.startInfo.updatedBy || '—'} · ${formatBeijingTime(data.startInfo.updatedAt)}`,
              },
            ]
          : []),
        {
          key: 'opening',
          label: '期初补入',
          children: `${data.startInfo?.openingCount ?? 0} 车 · ${tons(data.startInfo?.openingKg ?? 0)} 吨`,
        },
        {
          key: 'days',
          label: '付款账期',
          children: daysControl,
        },
      ]
    : [];

  return (
    <div className="pageStack">
      <PageHeader
        title="启用与期初"
        extra={
          <Space>
            {started && canManage && !editingOpening && (
              <Button
                type="primary"
                disabled={!openingQuery.isSuccess}
                onClick={enterEditOpening}
              >
                调整启用日与期初
              </Button>
            )}
            <Button
              icon={<RefreshCw size={15} />}
              loading={mainQuery.isFetching || historyQuery.isFetching || openingQuery.isFetching}
              onClick={() => {
                void mainQuery.refetch();
                if (started) void openingQuery.refetch();
                if (showSelector && activeDay) void historyQuery.refetch();
              }}
            >
              刷新
            </Button>
          </Space>
        }
      />

      {data && <SettlementStatusBanners data={data} showStartBanner={false} />}

      <QueryState
        isLoading={mainQuery.isLoading}
        isError={mainQuery.isError}
        error={mainQuery.error}
        onRetry={() => void mainQuery.refetch()}
      >
        {data && !started && (
          <Card size="small">
            <Space wrap size="middle">
              <Tag color={data.prices.length > 0 ? 'success' : 'warning'}>
                {data.prices.length > 0 ? '已配置初始定价' : '尚未配置价格（需总经理在 APP 定价）'}
              </Tag>
              <Space size="small">
                <span>付款账期：</span>
                {daysControl}
              </Space>
            </Space>
          </Card>
        )}

        {data && started && (
          <Card size="small">
            <Descriptions column={{ xs: 1, sm: 2, lg: 4 }} items={descriptionItems} />
          </Card>
        )}

        {data && showSelector && (
          <>
            <div className="filterCard">
              <Space wrap size="middle">
                <DatePicker
                  placeholder="选择结算启用日"
                  allowClear={!started}
                  maxDate={started ? maxEditDate : dayjs()}
                  value={activeDay ? dayjs(activeDay) : null}
                  onChange={(v) => {
                    const next = v?.format('YYYY-MM-DD') ?? '';
                    if (started) {
                      if (next) setEditDay(next);
                    } else {
                      actions.setFilter('day', next || undefined);
                      setSelectedIds([]);
                    }
                  }}
                />
                <Select
                  allowClear
                  placeholder="按客户筛选历史磅单"
                  showSearch={{ optionFilterProp: 'label' }}
                  popupMatchSelectWidth={300}
                  className={styles.customerSelect}
                  value={partyFilter}
                  disabled={!activeDay}
                  onChange={(v) => actions.setFilter('party', v)}
                  options={data.parties.map((p) => ({ value: p.code, label: `${p.name} · ${p.code}` }))}
                />
                <Input.Search
                  allowClear
                  placeholder="车牌或磅单号"
                  style={{ width: 200 }}
                  disabled={!activeDay}
                  value={draft.keyword}
                  onChange={(e) => {
                    setKeyword(e.target.value);
                    if (!e.target.value) actions.setKeyword('');
                  }}
                  onSearch={(v) => actions.setKeyword(v)}
                />
                <Button disabled={!activeDay || filteredCandidates.length === 0} onClick={selectAllFiltered}>
                  全选当前筛选 ({filteredCandidates.length})
                </Button>
                <Button disabled={!activeDay || filteredCandidates.length === 0} onClick={clearFilteredSelection}>
                  取消当前筛选
                </Button>
              </Space>
            </div>

            <div className={styles.openingSummary}>
              <Space wrap size="large">
                <span>
                  启用日：<strong>{activeDay || '未选择'}</strong>
                </span>
                {started && data.startInfo?.maxDay && (
                  <Tag color="warning">已有付款记录，最晚可调至 {data.startInfo.maxDay}</Tag>
                )}
                <span>
                  已带入期初未结：<strong>{selectedStats.count}</strong> 车 ·{' '}
                  <strong>{tons(selectedStats.kg)}</strong> 吨 ·{' '}
                  <strong>{selectedStats.partyCount}</strong> 家客户
                </span>
              </Space>
              {started ? (
                <Space>
                  <Button
                    disabled={updateStartMutation.isPending}
                    onClick={() => setEditingOpening(false)}
                  >
                    取消
                  </Button>
                  <Popconfirm
                    title={`确认将启用日调整为 ${activeDay}，并保留 ${selectedStats.count} 张期初未结磅单？`}
                    disabled={!activeDay || updateStartMutation.isPending || !historyQuery.isSuccess}
                    onConfirm={() =>
                      updateStartMutation.mutate({
                        action: 'update_start',
                        day: activeDay,
                        tickets: activeSelectedIds,
                      })
                    }
                  >
                    <Button
                      type="primary"
                      loading={updateStartMutation.isPending}
                      disabled={!activeDay || updateStartMutation.isPending || !historyQuery.isSuccess}
                    >
                      保存调整
                    </Button>
                  </Popconfirm>
                </Space>
              ) : (
                <Popconfirm
                  title={`确认从 ${activeDay} 启用并带入 ${selectedStats.count} 张历史未结磅单？`}
                  disabled={!activeDay || startMutation.isPending || !historyQuery.isSuccess}
                  onConfirm={() =>
                    startMutation.mutate({ action: 'start', day: activeDay, tickets: activeSelectedIds })
                  }
                >
                  <Button
                    type="primary"
                    loading={startMutation.isPending}
                    disabled={!activeDay || startMutation.isPending || !historyQuery.isSuccess}
                  >
                    确认启用
                  </Button>
                </Popconfirm>
              )}
            </div>

            {historyQuery.isError && (
              <Alert type="error" title={getApiErrorMessage(historyQuery.error)} />
            )}

            {activeDay && (
              <Table<Ticket>
                rowKey="id"
                loading={historyQuery.isFetching}
                columns={started ? openingColumns : baseColumns}
                dataSource={filteredCandidates}
                scroll={{ x: started ? 1180 : 1080 }}
                rowSelection={{
                  selectedRowKeys: activeSelectedIds,
                  preserveSelectedRowKeys: true,
                  getCheckboxProps: (t) => ({ disabled: lockedIdSet.has(t.id) }),
                  onChange: (keys) => {
                    const next = new Set(keys.map(Number));
                    for (const id of lockedIdSet) {
                      if (candidateMap.has(id)) next.add(id);
                    }
                    setSelectedIds(Array.from(next));
                  },
                }}
                pagination={{
                  current: state.page,
                  pageSize: state.pageSize,
                  pageSizeOptions: [10, 20, 50, 100],
                  showSizeChanger: true,
                  onChange: actions.setPage,
                }}
              />
            )}
          </>
        )}

        {data && started && !editingOpening && (
          <QueryState
            isLoading={openingQuery.isLoading}
            isError={openingQuery.isError}
            error={openingQuery.error}
            onRetry={() => void openingQuery.refetch()}
            isEmpty={Boolean(openingQuery.data) && openingQuery.data!.tickets.length === 0}
            emptyDescription="暂无期初未结磅单"
          >
            <Table<Ticket>
              rowKey="id"
              columns={openingColumns}
              dataSource={openingQuery.data?.tickets ?? []}
              loading={openingQuery.isFetching}
              rowClassName={(t) =>
                t.state === 'void' || t.state === 'changed' ? styles.changedRow : ''
              }
              scroll={{ x: 1180 }}
              pagination={{
                current: state.page,
                pageSize: state.pageSize,
                pageSizeOptions: [10, 20, 50, 100],
                showSizeChanger: true,
                onChange: actions.setPage,
              }}
            />
          </QueryState>
        )}
      </QueryState>
    </div>
  );
}
