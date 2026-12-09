import { useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, DatePicker, Segmented, Select, Skeleton, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import { CalendarDays, PackageOpen } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { paths } from '../../config/paths';
import { getApiErrorMessage } from '../../lib/api/errors';
import {
  materialStats,
  type MaterialStatsRecord,
} from '../../features/material-stats/api';
import styles from './MaterialStatsPage.module.css';

type Mode = 'today' | 'yesterday' | 'week' | 'last-week' | 'month' | 'last-month' | 'detail';

interface MaterialStatsConfig {
  key: 'wood-chips' | 'other' | 'koji';
  title: string;
  direction?: 'inbound' | 'outbound';
  materialCodes?: string[];
  excludeMaterialCodes?: string[];
  partyLabel: string;
  emptySubject: string;
  emptyAction: string;
  showMaterial?: boolean;
}

interface RecordGroup {
  date: string;
  records: MaterialStatsRecord[];
}

type StatsRow =
  | { key: string; kind: 'day'; date: string; records: MaterialStatsRecord[] }
  | { key: string; kind: 'record'; date: string; record: MaterialStatsRecord };

function MetricCard({
  primary,
  label,
  value,
  unit,
  hint,
}: {
  primary?: boolean;
  label: string;
  value: string;
  unit: string;
  hint: ReactNode;
}) {
  return (
    <div className={`${styles.metricCard} ${primary ? styles.metricPrimary : ''}`}>
      <div className={styles.metricLabel}>{label}</div>
      <div className={styles.metricValue}>
        {value}
        <small>{unit}</small>
      </div>
      <div className={styles.metricHint}>{hint}</div>
    </div>
  );
}

export const WOOD_CHIPS_STATS_CONFIG: MaterialStatsConfig = {
  key: 'wood-chips',
  title: '木片统计',
  direction: 'inbound',
  materialCodes: ['C-M-0008'],
  partyLabel: '供货商',
  emptySubject: '木片',
  emptyAction: '入库',
};

export const OTHER_MATERIALS_STATS_CONFIG: MaterialStatsConfig = {
  key: 'other',
  title: '粮食统计',
  excludeMaterialCodes: ['C-M-0002', 'C-M-0006', 'C-M-0008'],
  partyLabel: '供收方',
  emptySubject: '粮食',
  emptyAction: '数据',
  showMaterial: true,
};

export const KOJI_STATS_CONFIG: MaterialStatsConfig = {
  key: 'koji',
  title: '酒曲统计',
  materialCodes: ['C-M-0002'],
  partyLabel: '供收方',
  emptySubject: '酒曲',
  emptyAction: '数据',
};

const modeOrder: Mode[] = [
  'today',
  'yesterday',
  'week',
  'last-week',
  'month',
  'last-month',
  'detail',
];
const modeTitles: Record<Mode, string> = {
  today: '本日',
  yesterday: '昨日',
  week: '本周',
  'last-week': '上周',
  month: '本月',
  'last-month': '上月',
  detail: '详细',
};
const emptyPrefixes: Record<Mode, string> = {
  today: '今天',
  yesterday: '昨天',
  week: '本周',
  'last-week': '上周',
  month: '本月',
  'last-month': '上月',
  detail: '这段时间',
};
const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function calendarToday() {
  return dayjs().format('YYYY-MM-DD');
}

function mondayOf(date: string) {
  const value = dayjs(date);
  const weekday = value.day() === 0 ? 7 : value.day();
  return value.subtract(weekday - 1, 'day').format('YYYY-MM-DD');
}

function formatTonnes(milliTonne: number) {
  return (milliTonne / 1000).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function dayText(date: string) {
  const value = dayjs(date);
  return `${value.month() + 1}月${value.date()}日 ${weekdays[value.day()] ?? ''}`;
}

function shortDate(date: string) {
  const value = dayjs(date);
  return `${value.month() + 1}月${value.date()}日`;
}

function rangeText(from: string, to: string) {
  return from === to ? shortDate(from) : `${shortDate(from)}—${shortDate(to)}`;
}

function inclusiveDays(from: string, to: string) {
  return Math.max(1, dayjs(to).diff(dayjs(from), 'day') + 1);
}

function recordTimeText(record: MaterialStatsRecord, groupDate: string) {
  const actualDate = dayjs(record.issuedAt).format('YYYY-MM-DD');
  const time = dayjs(record.issuedAt).format('HH:mm');
  return actualDate === groupDate ? time : `${shortDate(actualDate)} ${time}`;
}

function groupRecords(records: MaterialStatsRecord[]): RecordGroup[] {
  const map = new Map<string, MaterialStatsRecord[]>();
  records.forEach((record) => {
    const key = dayjs(record.issuedAt).format('YYYY-MM-DD');
    const list = map.get(key);
    if (list) list.push(record);
    else map.set(key, [record]);
  });
  return [...map.entries()]
    .sort(([left], [right]) => (left < right ? 1 : -1))
    .map(([date, list]) => ({
      date,
      records: [...list].sort((left, right) => left.issuedAt.localeCompare(right.issuedAt)),
    }));
}

function summarizeDirection(
  records: MaterialStatsRecord[],
  fallback?: 'inbound' | 'outbound',
) {
  const inbound = { count: 0, tonnes: 0 };
  const outbound = { count: 0, tonnes: 0 };
  for (const record of records) {
    const direction = record.direction ?? fallback;
    if (direction === 'inbound') {
      inbound.count += 1;
      inbound.tonnes += record.netMilliTonne;
    } else if (direction === 'outbound') {
      outbound.count += 1;
      outbound.tonnes += record.netMilliTonne;
    }
  }
  return { inbound, outbound };
}

function modeFromPath(pathname: string): Mode {
  const value = pathname.split('/')[3];
  return modeOrder.includes(value as Mode) ? (value as Mode) : 'today';
}

function flowLabelOf(direction?: 'inbound' | 'outbound') {
  if (direction === 'inbound') return '入库';
  if (direction === 'outbound') return '出库';
  return '出入库';
}

function resolveRange(mode: Mode, range: [Dayjs, Dayjs]): { from: string; to: string } {
  const today = calendarToday();
  if (mode === 'today') return { from: today, to: today };
  if (mode === 'yesterday') {
    const yesterday = dayjs(today).subtract(1, 'day').format('YYYY-MM-DD');
    return { from: yesterday, to: yesterday };
  }
  if (mode === 'week') return { from: mondayOf(today), to: today };
  if (mode === 'last-week') {
    const monday = mondayOf(today);
    return {
      from: dayjs(monday).subtract(7, 'day').format('YYYY-MM-DD'),
      to: dayjs(monday).subtract(1, 'day').format('YYYY-MM-DD'),
    };
  }
  if (mode === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  if (mode === 'last-month') {
    const lastMonth = dayjs(today).subtract(1, 'month');
    return {
      from: lastMonth.startOf('month').format('YYYY-MM-DD'),
      to: lastMonth.endOf('month').format('YYYY-MM-DD'),
    };
  }
  return { from: range[0].format('YYYY-MM-DD'), to: range[1].format('YYYY-MM-DD') };
}

export default function MaterialStatsPage({ config }: { config: MaterialStatsConfig }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const mode = modeFromPath(pathname);
  const [party, setParty] = useState('');
  const [range, setRange] = useState<[Dayjs, Dayjs]>(() => {
    const today = calendarToday();
    return [dayjs(`${today.slice(0, 8)}01`), dayjs(today)];
  });

  const { from, to } = resolveRange(mode, range);
  const baseParams: Record<string, unknown> = {
    period: 'range',
    from,
    to,
    ...(config.materialCodes?.length ? { materialCodes: config.materialCodes.join(',') } : {}),
    ...(config.excludeMaterialCodes?.length
      ? { excludeMaterialCodes: config.excludeMaterialCodes.join(',') }
      : {}),
    ...(party ? { partyCode: party } : {}),
  };

  // 出入库分别查询：既得到分方向的汇总，也能给每条记录标明方向。
  const flowLabel = flowLabelOf(config.direction);
  const showInbound = config.direction !== 'outbound';
  const showOutbound = config.direction !== 'inbound';
  const inboundQuery = useQuery({
    queryKey: ['material-stats', config.title, 'inbound', baseParams],
    queryFn: () => materialStats({ ...baseParams, direction: 'inbound' }),
    enabled: showInbound,
    refetchInterval: 60_000,
  });
  const outboundQuery = useQuery({
    queryKey: ['material-stats', config.title, 'outbound', baseParams],
    queryFn: () => materialStats({ ...baseParams, direction: 'outbound' }),
    enabled: showOutbound,
    refetchInterval: 60_000,
  });

  const inboundData = showInbound ? inboundQuery.data : undefined;
  const outboundData = showOutbound ? outboundQuery.data : undefined;
  const isLoading = (showInbound && inboundQuery.isLoading) || (showOutbound && outboundQuery.isLoading);
  const failedQuery = showInbound && inboundQuery.isError
    ? inboundQuery
    : showOutbound && outboundQuery.isError
      ? outboundQuery
      : null;
  const refetch = () => {
    if (showInbound) void inboundQuery.refetch();
    if (showOutbound) void outboundQuery.refetch();
  };
  const flow = {
    inbound: {
      count: inboundData?.ticketCount ?? 0,
      tonnes: inboundData?.totalNetMilliTonne ?? 0,
    },
    outbound: {
      count: outboundData?.ticketCount ?? 0,
      tonnes: outboundData?.totalNetMilliTonne ?? 0,
    },
  };
  const ticketCount = flow.inbound.count + flow.outbound.count;
  const totalNetMilliTonne = flow.inbound.tonnes + flow.outbound.tonnes;
  const parties = useMemo(() => {
    const merged = new Map<string, { code: string; name: string }>();
    for (const item of [...(inboundData?.parties ?? []), ...(outboundData?.parties ?? [])]) {
      merged.set(item.code, item);
    }
    return [...merged.values()];
  }, [inboundData?.parties, outboundData?.parties]);
  const records = useMemo(
    () => [
      ...(inboundData?.records ?? []).map((record) => ({ ...record, direction: 'inbound' as const })),
      ...(outboundData?.records ?? []).map((record) => ({ ...record, direction: 'outbound' as const })),
    ],
    [inboundData?.records, outboundData?.records],
  );
  const groups = useMemo(() => groupRecords(records), [records]);
  const tabLabel = (value: Mode) => (value === 'detail' ? '详细查询' : `${modeTitles[value]}${flowLabel}`);
  const showParty = !party;
  const partyName = parties.find((item) => item.code === party)?.name;

  const rangeDays = inclusiveDays(from, to);
  const perTicket = ticketCount > 0 ? totalNetMilliTonne / ticketCount : 0;
  const rows = useMemo<StatsRow[]>(
    () => groups.flatMap((group) => [
      {
        key: `day:${group.date}`,
        kind: 'day' as const,
        date: group.date,
        records: group.records,
      },
      ...group.records.map((record): StatsRow => ({
        key: `record:${group.date}:${record.ticketNo}`,
        kind: 'record',
        date: group.date,
        record,
      })),
    ]),
    [groups],
  );

  const columnCount = showParty ? 4 : 3;
  const hideOnDayRow = (row: StatsRow) => (row.kind === 'day' ? { colSpan: 0 } : {});
  const columns: ColumnsType<StatsRow> = [
    {
      title: '时间',
      key: 'time',
      width: 156,
      onCell: (row) => (row.kind === 'day' ? { colSpan: columnCount } : {}),
      render: (_, row) => {
        if (row.kind === 'day') {
          const dayFlow = summarizeDirection(row.records, config.direction);
          return (
            <div className={styles.dayHeader}>
              <span className={styles.dayTitle}>
                <CalendarDays size={16} aria-hidden="true" />
                <span>{dayText(row.date)}</span>
              </span>
              <span className={styles.dayTotal}>
                {showInbound ? (
                  <>
                    入库 <strong>{dayFlow.inbound.count}</strong> 车 ·{' '}
                    <strong>{formatTonnes(dayFlow.inbound.tonnes)}</strong> 吨
                  </>
                ) : null}
                {showInbound && showOutbound ? <span className={styles.dayDivider}>|</span> : null}
                {showOutbound ? (
                  <>
                    出库 <strong>{dayFlow.outbound.count}</strong> 车 ·{' '}
                    <strong>{formatTonnes(dayFlow.outbound.tonnes)}</strong> 吨
                  </>
                ) : null}
              </span>
            </div>
          );
        }
        return <span className={styles.timeCell}>{recordTimeText(row.record, row.date)}</span>;
      },
    },
    {
      title: '车牌',
      key: 'plate',
      width: 200,
      onCell: hideOnDayRow,
      render: (_, row) => {
        if (row.kind !== 'record') return null;
        const direction = row.record.direction ?? config.direction;
        return (
          <div className={styles.plateCell}>
            <div className={styles.plateLine}>
              {direction ? (
                <span
                  className={`${styles.directionTag} ${
                    direction === 'outbound' ? styles.directionOut : styles.directionIn
                  }`}
                >
                  {direction === 'outbound' ? '出库' : '入库'}
                </span>
              ) : null}
              <span>{row.record.plate}</span>
              {config.showMaterial && row.record.materialName ? (
                <span className={styles.materialTag} title="粮食品类">
                  {row.record.materialName}
                </span>
              ) : null}
            </div>
          </div>
        );
      },
    },
    ...(showParty
      ? [{
        title: '客户',
        key: 'customer',
        width: 220,
        onCell: hideOnDayRow,
        render: (_: unknown, row: StatsRow) => (
          row.kind === 'record'
            ? <span className={styles.customerCell}>{row.record.partyName || '—'}</span>
            : null
        ),
      }]
      : []),
    {
      title: '净重（吨）',
      key: 'net',
      width: 132,
      align: 'right' as const,
      onCell: hideOnDayRow,
      render: (_, row) => (
        row.kind === 'record'
          ? <span className={styles.netCell}>{formatTonnes(row.record.netMilliTonne)}</span>
          : null
      ),
    },
  ];

  let content: ReactNode = null;
  if (isLoading) {
    content = <Skeleton active paragraph={{ rows: 6 }} />;
  } else if (failedQuery) {
    content = (
      <Alert
        type="error"
        showIcon
        title={`数据加载失败：${getApiErrorMessage(failedQuery.error)}`}
        action={<Button onClick={refetch}>重试</Button>}
      />
    );
  } else if (ticketCount === 0) {
    content = (
      <div className={styles.empty}>
        <PackageOpen size={56} strokeWidth={1.2} aria-hidden />
        <div className={styles.emptyTitle}>
          {`${emptyPrefixes[mode]}还没有${config.emptySubject}${config.emptyAction}`}
        </div>
        <div className={styles.emptyHint}>有新的过磅单后会自动显示</div>
      </div>
    );
  } else {
    content = (
      <section className={styles.recordsCard} aria-label="每日统计单据">
        <header className={styles.recordsHeader}>
          <div>
            <h2 className={styles.recordsTitle}>每日单据</h2>
            <p className={styles.recordsHint}>按自然日分组，逐车展示{flowLabel}明细。</p>
          </div>
          <div className={styles.recordsMeta}>
            <span><strong>{groups.length}</strong> 个统计日</span>
            {showInbound ? <span>入库 <strong>{flow.inbound.count}</strong> 车</span> : null}
            {showOutbound ? <span>出库 <strong>{flow.outbound.count}</strong> 车</span> : null}
          </div>
        </header>
        <Table<StatsRow>
          className={styles.table}
          rowKey="key"
          columns={columns}
          dataSource={rows}
          pagination={false}
          size="middle"
          rowClassName={(row) => (row.kind === 'day' ? styles.dayRow : '')}
          scroll={{ x: showParty ? 760 : 560 }}
        />
      </section>
    );
  }

  return (
    <>
      <PageHeader
        title={config.title}
        description={`按自然日查看${config.emptySubject}${flowLabel}车次、净重与逐车明细。`}
      />
      <div className={styles.page}>
        <div className={styles.toolbar}>
          <Segmented
            className={styles.tabs}
            value={mode}
            options={modeOrder.map((item) => ({ value: item, label: tabLabel(item) }))}
            onChange={(value) => navigate(paths.materialStats(config.key, value as Mode))}
          />
          <div className={styles.filters}>
            <div className={styles.filterField}>
              <span className={styles.filterLabel}>{config.partyLabel}</span>
              <Select
                aria-label={config.partyLabel}
                className={styles.customer}
                value={party}
                options={[
                  { value: '', label: `全部${config.partyLabel}` },
                  ...parties.map((item) => ({ value: item.code, label: item.name })),
                ]}
                onChange={setParty}
              />
            </div>
            {mode === 'detail' ? (
              <div className={styles.filterField}>
                <span className={styles.filterLabel}>日期范围</span>
                <DatePicker.RangePicker
                  aria-label="日期范围"
                  className={styles.range}
                  value={range}
                  allowClear={false}
                  format="YYYY-MM-DD"
                  onChange={(values) => {
                    if (values?.[0] && values[1]) setRange([values[0], values[1]]);
                  }}
                />
              </div>
            ) : null}
          </div>
        </div>

        <div className={styles.metrics}>
          <MetricCard
            primary
            label={mode === 'detail' ? `所选时段${flowLabel}净重` : `${tabLabel(mode)}净重`}
            value={formatTonnes(totalNetMilliTonne)}
            unit="吨"
            hint={`${rangeText(from, to)}${partyName ? ` · ${partyName}` : ''}`}
          />
          {showInbound ? (
            <MetricCard
              label="入库车次"
              value={String(flow.inbound.count)}
              unit="车"
              hint={`${formatTonnes(flow.inbound.tonnes)} 吨`}
            />
          ) : null}
          {showOutbound ? (
            <MetricCard
              label="出库车次"
              value={String(flow.outbound.count)}
              unit="车"
              hint={`${formatTonnes(flow.outbound.tonnes)} 吨`}
            />
          ) : null}
          {(!showInbound || !showOutbound) ? (
            <MetricCard
              label="日均净重"
              value={formatTonnes(totalNetMilliTonne / rangeDays)}
              unit="吨"
              hint={`按 ${rangeDays} 个自然日计算`}
            />
          ) : null}
          <MetricCard
            label="单均净重"
            value={formatTonnes(perTicket)}
            unit="吨"
            hint={ticketCount > 0 ? `按 ${ticketCount} 车计算` : '暂无单据'}
          />
        </div>

        {content}
      </div>
    </>
  );
}
