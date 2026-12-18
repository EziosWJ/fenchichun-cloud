import { useEffect, useMemo, useState } from 'react';
import { Button, Card, DatePicker, Input, Select, Space, Switch, Table, Tabs, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { ledger, priceHistory } from '../../features/settlement/api';
import {
  buildEffectivePriceIntervals,
  filterEffectivePriceIntervals,
  formatEffectivePriceRange,
  lookupPriceOnDate,
  money,
  resolveEffectivePrices,
  type EffectivePartyPrice,
  type EffectivePriceInterval,
  type EffectivePriceKind,
  type EffectivePriceStatus,
} from '../../features/settlement/format';
import type { PriceRecord } from '../../features/settlement/types';
import { beijingBusinessToday, formatBeijingTime } from '../../features/weighbridge/time';
import { useListDraft } from '../../hooks/useListDraft';
import { useListUrlState } from '../../hooks/useListUrlState';
import { SettlementStatusBanners } from './components/SettlementStatusBanners';
import styles from './settlement.module.css';

const config = {
  filters: {
    only: ['exclusive', 'unpriced'],
    party: 'text',
    from: 'date',
    to: 'date',
    lookupDay: 'date',
    historyScope: ['uniform', 'exclusive'],
    historyParty: 'text',
    historyFrom: 'date',
    historyTo: 'date',
    tab: ['schedule', 'history'],
  },
  sortKeys: [],
  pageSizeOptions: [10, 15, 20, 50],
  defaultPageSize: 15,
} as const;

const priceKindLabels: Record<EffectivePriceKind, string> = {
  uniform: '统一价',
  exclusive: '专属价',
};

const priceStatusLabels: Record<EffectivePriceStatus, string> = {
  upcoming: '待生效',
  current: '当前生效',
  historical: '历史',
};

const priceStatusColors: Record<EffectivePriceStatus, string> = {
  upcoming: 'cyan',
  current: 'success',
  historical: 'default',
};

export default function SettlementPricesPage() {
  const today = beijingBusinessToday();
  const { state, actions } = useListUrlState(config);
  const {
    only,
    party: scheduleParty = '',
    from: rangeFrom,
    to: rangeTo,
    lookupDay,
    historyScope,
    historyParty = '',
    historyFrom,
    historyTo,
    tab,
  } = state.filters;
  const onlyExclusive = only === 'exclusive';
  const onlyUnpriced = only === 'unpriced';
  const activeTab = tab ?? 'schedule';
  const { draft, setKeyword } = useListDraft(state.keyword, state.filters);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(15);

  const scopeParam = historyParty ? 'exclusive' : historyScope;

  const q = useQuery({
    queryKey: ['dg-ledger', '', '', ''],
    queryFn: () => ledger({}),
    retry: false,
  });

  const historyQuery = useQuery({
    queryKey: [
      'dg-price-history',
      scopeParam ?? '',
      historyParty,
      historyFrom ?? '',
      historyTo ?? '',
      historyPage,
      historyPageSize,
    ],
    queryFn: () =>
      priceHistory({
        scope: scopeParam,
        party: historyParty || undefined,
        from: historyFrom,
        to: historyTo,
        page: historyPage,
        pageSize: historyPageSize,
      }),
    retry: false,
  });

  useEffect(() => {
    setHistoryPage(1);
  }, [scopeParam, historyParty, historyFrom, historyTo]);

  const data = q.data;

  const partyNameMap = useMemo(
    () => new Map((data?.parties ?? []).map((p) => [p.code, p.name])),
    [data?.parties],
  );

  const effective = useMemo(
    () => resolveEffectivePrices(data?.prices ?? [], data?.parties ?? [], today),
    [data?.prices, data?.parties, today],
  );

  const filteredParties = useMemo(() => {
    const kw = state.keyword.trim().toLowerCase();
    return effective.partyPrices.filter((item) => {
      if (onlyExclusive && (!item.current || item.inherited)) return false;
      if (onlyUnpriced && item.current) return false;
      if (kw && !item.name.toLowerCase().includes(kw) && !item.party.toLowerCase().includes(kw)) {
        return false;
      }
      return true;
    });
  }, [effective.partyPrices, state.keyword, onlyExclusive, onlyUnpriced]);

  const priceIntervals = useMemo(
    () => buildEffectivePriceIntervals(data?.prices ?? [], scheduleParty, today),
    [data?.prices, scheduleParty, today],
  );

  const visibleIntervals = useMemo(
    () => filterEffectivePriceIntervals(priceIntervals, rangeFrom, rangeTo),
    [priceIntervals, rangeFrom, rangeTo],
  );

  const lookup = useMemo(
    () =>
      lookupDay ? lookupPriceOnDate(data?.prices ?? [], scheduleParty, lookupDay, today) : null,
    [data?.prices, scheduleParty, lookupDay, today],
  );

  const historySelection = historyParty
    ? `party:${historyParty}`
    : historyScope === 'uniform'
      ? 'uniform'
      : 'all';

  const historyPartyOptions = useMemo(
    () => [
      { value: 'all', label: '全部对象' },
      { value: 'uniform', label: '仅统一价' },
      ...(data?.parties ?? []).map((p) => ({
        value: `party:${p.code}`,
        label: `${p.name} · ${p.code}`,
      })),
    ],
    [data?.parties],
  );

  const effectiveColumns: ColumnsType<EffectivePartyPrice> = [
    { title: '客户', dataIndex: 'name', width: 200 },
    {
      title: '客户编码',
      dataIndex: 'party',
      width: 140,
      render: (v: string) => <span className="monoCode">{v}</span>,
    },
    {
      title: '当前生效单价（元/吨）',
      align: 'right',
      width: 160,
      render: (_, r) =>
        r.current ? <strong>¥{money(r.current.cents)}</strong> : <Typography.Text type="secondary">—</Typography.Text>,
    },
    {
      title: '价格来源',
      width: 130,
      render: (_, r) =>
        !r.current ? (
          <Tag color="warning">未定价</Tag>
        ) : r.inherited ? (
          <Tag>沿用统一价</Tag>
        ) : (
          <Tag color="blue">专属价</Tag>
        ),
    },
    {
      title: '生效日',
      width: 120,
      render: (_, r) => r.current?.day ?? '—',
    },
    {
      title: '预约未来专属价',
      width: 220,
      render: (_, r) =>
        r.upcoming ? (
          <Tag color="cyan">
            {r.upcoming.day} 起 ¥{money(r.upcoming.cents)}/吨
          </Tag>
        ) : (
          '—'
        ),
    },
  ];

  const intervalColumns: ColumnsType<EffectivePriceInterval> = [
    {
      title: '生效区间',
      dataIndex: 'from',
      width: 230,
      render: (_, r) => formatEffectivePriceRange(r),
    },
    {
      title: '持续天数',
      dataIndex: 'days',
      width: 110,
      render: (days: number | null) => (days === null ? '—' : `${days} 天`),
    },
    {
      title: '适用单价（元/吨）',
      dataIndex: 'cents',
      align: 'right',
      width: 160,
      render: (c: number) => <strong>¥{money(c)}</strong>,
    },
    {
      title: '价格类型',
      dataIndex: 'kind',
      width: 120,
      render: (kind: EffectivePriceKind) => (
        <Tag color={kind === 'exclusive' ? 'blue' : undefined}>{priceKindLabels[kind]}</Tag>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 120,
      render: (status: EffectivePriceStatus) => (
        <Tag color={priceStatusColors[status]}>{priceStatusLabels[status]}</Tag>
      ),
    },
  ];

  const historyColumns: ColumnsType<PriceRecord> = [
    { title: '生效业务日', dataIndex: 'day', width: 120 },
    {
      title: '适用对象',
      dataIndex: 'party',
      width: 200,
      render: (code: string) =>
        code ? (
          <Space size={6}>
            <Tag color="blue">专属价</Tag>
            <span>{partyNameMap.get(code) ?? code}</span>
          </Space>
        ) : (
          <Tag>统一价</Tag>
        ),
    },
    {
      title: '单价（元/吨）',
      dataIndex: 'cents',
      align: 'right',
      width: 150,
      render: (c: number) => <strong>¥{money(c)}</strong>,
    },
    {
      title: '录入人',
      dataIndex: 'createdBy',
      width: 120,
      render: (v: string) => v || '—',
    },
    {
      title: '录入时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (v: string) => formatBeijingTime(v),
    },
  ];

  const historyTotal = historyQuery.data?.total;

  return (
    <div className="pageStack">
      <PageHeader
        title="价格查询"
        extra={
          <Button
            icon={<RefreshCw size={15} />}
            loading={q.isFetching || historyQuery.isFetching}
            onClick={() => {
              void q.refetch();
              void historyQuery.refetch();
            }}
          >
            刷新
          </Button>
        }
      />

      {data && <SettlementStatusBanners data={data} showUnpricedBanner />}

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        onRetry={() => void q.refetch()}
      >
        {data && (
          <>
            <Card size="small">
              <Space wrap size="large">
                <div>
                  <Typography.Text type="secondary">当前生效统一价（业务日 {today}）</Typography.Text>
                  <div className={styles.priceCardValue}>
                    {effective.uniformCurrent ? `¥${money(effective.uniformCurrent.cents)} / 吨` : '未设置'}
                  </div>
                </div>
                {effective.uniformCurrent && (
                  <Tag>生效日 {effective.uniformCurrent.day}</Tag>
                )}
                {effective.uniformUpcoming && (
                  <Tag color="cyan">
                    预约调价：{effective.uniformUpcoming.day} 起 ¥{money(effective.uniformUpcoming.cents)}/吨
                  </Tag>
                )}
              </Space>
            </Card>

            <div className="filterCard">
              <Space wrap size="middle">
                <Input.Search
                  allowClear
                  placeholder="搜索客户名称或编码"
                  style={{ width: 220 }}
                  value={draft.keyword}
                  onChange={(e) => {
                    setKeyword(e.target.value);
                    if (!e.target.value) actions.setKeyword('');
                  }}
                  onSearch={(v) => actions.setKeyword(v)}
                />
                <Space size="small">
                  <span>仅看专属价</span>
                  <Switch
                    checked={onlyExclusive}
                    onChange={(checked) =>
                      actions.setFilter('only', checked ? 'exclusive' : undefined)
                    }
                  />
                </Space>
                <Space size="small">
                  <span>仅看未定价</span>
                  <Switch
                    checked={onlyUnpriced}
                    onChange={(checked) =>
                      actions.setFilter('only', checked ? 'unpriced' : undefined)
                    }
                  />
                </Space>
                <Button onClick={() => actions.reset()}>重置</Button>
              </Space>
            </div>

            <Table<EffectivePartyPrice>
              rowKey="party"
              columns={effectiveColumns}
              dataSource={filteredParties}
              loading={q.isFetching}
              scroll={{ x: 960 }}
              pagination={{
                current: state.page,
                pageSize: state.pageSize,
                pageSizeOptions: [10, 15, 20, 50],
                showSizeChanger: true,
                onChange: actions.setPage,
              }}
            />

            <Card size="small">
              <Tabs
                activeKey={activeTab}
                onChange={(k) => actions.setFilter('tab', k)}
                items={[
                  {
                    key: 'schedule',
                    label: '生效价区间',
                    children: (
                      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
                        <Space wrap>
                          <Select
                            showSearch={{ optionFilterProp: 'label' }}
                            style={{ width: 260 }}
                            placeholder="适用对象"
                            value={scheduleParty}
                            onChange={(v) => actions.setFilter('party', v || undefined)}
                            options={[
                              { value: '', label: '统一价' },
                              ...data.parties.map((p) => ({ value: p.code, label: `${p.name} · ${p.code}` })),
                            ]}
                          />
                          <DatePicker.RangePicker
                            placeholder={['生效起始日', '生效截止日']}
                            format="YYYY-MM-DD"
                            value={rangeFrom && rangeTo ? [dayjs(rangeFrom), dayjs(rangeTo)] : null}
                            onChange={(_, strings) =>
                              actions.setFilters({
                                from: strings[0] || undefined,
                                to: strings[1] || undefined,
                              })
                            }
                          />
                          <DatePicker
                            placeholder="按日期查价"
                            format="YYYY-MM-DD"
                            value={lookupDay ? dayjs(lookupDay) : null}
                            onChange={(d) => actions.setFilter('lookupDay', d?.format('YYYY-MM-DD'))}
                          />
                          {lookupDay && (
                            <Space wrap size="middle" data-testid="price-lookup-result">
                              <span>{lookupDay}</span>
                              {lookup ? (
                                <>
                                  <strong>¥{money(lookup.cents)} / 吨</strong>
                                  <Tag color={lookup.kind === 'exclusive' ? 'blue' : undefined}>
                                    {priceKindLabels[lookup.kind]}
                                  </Tag>
                                  <span>生效起始日 {lookup.effectiveFrom}</span>
                                </>
                              ) : (
                                <Tag color="warning">未定价</Tag>
                              )}
                            </Space>
                          )}
                        </Space>
                        <Table<EffectivePriceInterval>
                          rowKey="key"
                          size="small"
                          columns={intervalColumns}
                          dataSource={visibleIntervals}
                          pagination={{
                            current: state.page,
                            pageSize: state.pageSize,
                            pageSizeOptions: [10, 15, 20, 50],
                            showSizeChanger: true,
                            onChange: actions.setPage,
                          }}
                          scroll={{ x: 740 }}
                        />
                      </Space>
                    ),
                  },
                  {
                    key: 'history',
                    label: historyTotal === undefined ? '历史调价记录' : `历史调价记录 (${historyTotal})`,
                    children: (
                      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
                        <Space wrap>
                          <Select
                            showSearch={{ optionFilterProp: 'label' }}
                            style={{ width: 260 }}
                            value={historySelection}
                            onChange={(value) => {
                              if (value === 'all') {
                                actions.setFilters({ historyScope: undefined, historyParty: undefined });
                              } else if (value === 'uniform') {
                                actions.setFilters({ historyScope: 'uniform', historyParty: undefined });
                              } else {
                                actions.setFilters({
                                  historyScope: 'exclusive',
                                  historyParty: value.slice('party:'.length),
                                });
                              }
                            }}
                            options={historyPartyOptions}
                          />
                          <DatePicker.RangePicker
                            placeholder={['生效起始日', '生效截止日']}
                            format="YYYY-MM-DD"
                            value={historyFrom && historyTo ? [dayjs(historyFrom), dayjs(historyTo)] : null}
                            onChange={(_, strings) =>
                              actions.setFilters({
                                historyFrom: strings[0] || undefined,
                                historyTo: strings[1] || undefined,
                              })
                            }
                          />
                          <Button
                            onClick={() => {
                              actions.setFilters({
                                historyScope: undefined,
                                historyParty: undefined,
                                historyFrom: undefined,
                                historyTo: undefined,
                              });
                              setHistoryPage(1);
                            }}
                          >
                            重置
                          </Button>
                        </Space>
                        <QueryState
                          isLoading={historyQuery.isLoading}
                          isError={historyQuery.isError}
                          error={historyQuery.error}
                          onRetry={() => void historyQuery.refetch()}
                          isEmpty={Boolean(historyQuery.data) && historyQuery.data!.items.length === 0}
                          emptyDescription="暂无调价记录"
                        >
                          <Table<PriceRecord>
                            rowKey="id"
                            size="small"
                            columns={historyColumns}
                            dataSource={historyQuery.data?.items ?? []}
                            loading={historyQuery.isFetching}
                            scroll={{ x: 760 }}
                            pagination={{
                              current: historyPage,
                              pageSize: historyPageSize,
                              total: historyQuery.data?.total ?? 0,
                              pageSizeOptions: [10, 15, 20, 50],
                              showSizeChanger: true,
                              showTotal: (total) => `共 ${total} 条`,
                              onChange: (page, pageSize) => {
                                if (pageSize !== historyPageSize) {
                                  setHistoryPageSize(pageSize);
                                  setHistoryPage(1);
                                } else {
                                  setHistoryPage(page);
                                }
                              },
                            }}
                          />
                        </QueryState>
                      </Space>
                    ),
                  },
                ]}
              />
            </Card>
          </>
        )}
      </QueryState>
    </div>
  );
}
