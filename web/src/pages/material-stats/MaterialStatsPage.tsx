import { useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, DatePicker, Segmented, Select, Skeleton } from 'antd';
import { useQuery } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import { PackageOpen } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { paths } from '../../config/paths';
import { getApiErrorMessage } from '../../lib/api/errors';
import {
  materialStats,
  type MaterialStatsRecord,
} from '../../features/material-stats/api';
import styles from '../distiller-grains/DistillerGrainsPage.module.css';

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

  const changeStart = (value: Dayjs | null) => {
    if (!value) return;
    setRange([value, value.isAfter(range[1]) ? value : range[1]]);
  };
  const changeEnd = (value: Dayjs | null) => {
    if (!value) return;
    setRange([value.isBefore(range[0]) ? value : range[0], value]);
  };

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
        <PackageOpen size={60} strokeWidth={1.2} aria-hidden />
        <div className={styles.emptyTitle}>
          {`${emptyPrefixes[mode]}还没有${config.emptySubject}${config.emptyAction}`}
        </div>
        <div className={styles.emptyHint}>有新的过磅单后会自动显示</div>
      </div>
    );
  } else {
    content = (
      <div className={styles.list}>
        {groups.map((group) => (
          <section key={group.date}>
            <div className={styles.groupHead}>
              <span>{dayText(group.date)}</span>
              <span>
                {group.records.length} 车 ·{' '}
                {formatTonnes(group.records.reduce((sum, record) => sum + record.netMilliTonne, 0))} 吨
              </span>
            </div>
            {group.records.map((record) => {
              const direction = record.direction ?? config.direction;
              return (
                <div
                  key={record.ticketNo}
                  className={`${styles.recordRow} ${showParty ? '' : styles.recordRowNoCustomer}`}
                >
                  <span className={styles.recordTime}>{recordTimeText(record, group.date)}</span>
                  <span className={styles.recordPlate}>
                    {direction ? (
                      <span
                        className={`${styles.directionTag} ${
                          direction === 'outbound' ? styles.directionOut : styles.directionIn
                        }`}
                      >
                        {direction === 'outbound' ? '出库' : '入库'}
                      </span>
                    ) : null}
                    {record.plate}
                    {config.showMaterial && record.materialName ? (
                      <small
                        style={{
                          marginLeft: 8,
                          fontWeight: 400,
                          color: 'var(--ant-color-text-secondary)',
                        }}
                      >
                        {record.materialName}
                      </small>
                    ) : null}
                  </span>
                  {showParty ? (
                    <span className={styles.recordCustomer}>{record.partyName || '—'}</span>
                  ) : null}
                  <span className={styles.recordWeight}>
                    {formatTonnes(record.netMilliTonne)}
                    <small>吨</small>
                  </span>
                </div>
              );
            })}
          </section>
        ))}
      </div>
    );
  }

  return (
    <>
      <PageHeader title={config.title} />
      <div className={styles.page}>
        <Segmented
          block
          size="large"
          className={styles.tabs}
          value={mode}
          options={modeOrder.map((item) => ({ value: item, label: tabLabel(item) }))}
          onChange={(value) => navigate(paths.materialStats(config.key, value as Mode))}
        />
        <div className={styles.filters}>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{config.partyLabel}</span>
            <Select
              aria-label={config.partyLabel}
              size="large"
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
            <>
              <div className={styles.field}>
                <span className={styles.fieldLabel}>开始日期</span>
                <DatePicker
                  aria-label="开始日期"
                  size="large"
                  className={styles.datePicker}
                  value={range[0]}
                  allowClear={false}
                  format="YYYY年M月D日"
                  onChange={changeStart}
                />
              </div>
              <div className={styles.field}>
                <span className={styles.fieldLabel}>结束日期</span>
                <DatePicker
                  aria-label="结束日期"
                  size="large"
                  className={styles.datePicker}
                  value={range[1]}
                  allowClear={false}
                  format="YYYY年M月D日"
                  onChange={changeEnd}
                />
              </div>
            </>
          ) : null}
        </div>
        <section className={styles.summary}>
          <div className={styles.summaryLabel}>
            {mode === 'detail' ? `${flowLabel}合计` : `${tabLabel(mode)}合计`}
          </div>
          <div className={styles.summaryDate}>
            {rangeText(from, to)}
            {partyName ? ` · ${partyName}` : ''}
          </div>
          <div className={styles.summaryValue}>
            {formatTonnes(totalNetMilliTonne)}
            <span className={styles.summaryUnit}>吨</span>
          </div>
          <div className={styles.summaryFlows}>
            {showInbound ? (
              <span className={styles.summaryFlow}>
                <span className={`${styles.directionTag} ${styles.directionIn}`}>入库</span>
                {flow.inbound.count} 车 · {formatTonnes(flow.inbound.tonnes)} 吨
              </span>
            ) : null}
            {showOutbound ? (
              <span className={styles.summaryFlow}>
                <span className={`${styles.directionTag} ${styles.directionOut}`}>出库</span>
                {flow.outbound.count} 车 · {formatTonnes(flow.outbound.tonnes)} 吨
              </span>
            ) : null}
          </div>
        </section>
        {content}
      </div>
    </>
  );
}
