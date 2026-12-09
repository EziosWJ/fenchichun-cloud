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

type Mode = 'today' | 'week' | 'month' | 'detail';

interface MaterialStatsConfig {
  title: string;
  direction?: 'inbound' | 'outbound';
  materialCodes?: string[];
  excludeMaterialCodes?: string[];
  partyLabel: string;
  summaryPrefix: string;
  emptySubject: string;
  emptyAction: string;
  showMaterial?: boolean;
}

interface RecordGroup {
  date: string;
  records: MaterialStatsRecord[];
}

export const WOOD_CHIPS_STATS_CONFIG: MaterialStatsConfig = {
  title: '木片统计',
  direction: 'inbound',
  materialCodes: ['C-M-0008'],
  partyLabel: '供货商',
  summaryPrefix: '入库',
  emptySubject: '木片',
  emptyAction: '入库',
};

export const OTHER_MATERIALS_STATS_CONFIG: MaterialStatsConfig = {
  title: '粮食统计',
  excludeMaterialCodes: ['C-M-0002', 'C-M-0006', 'C-M-0008'],
  partyLabel: '供收方',
  summaryPrefix: '',
  emptySubject: '粮食',
  emptyAction: '数据',
  showMaterial: true,
};

export const KOJI_STATS_CONFIG: MaterialStatsConfig = {
  title: '酒曲统计',
  materialCodes: ['C-M-0002'],
  partyLabel: '供收方',
  summaryPrefix: '',
  emptySubject: '酒曲',
  emptyAction: '数据',
};

const modeOrder: Mode[] = ['today', 'week', 'month', 'detail'];
const materialStatsTabs = [
  { value: 'wood-chips', label: '木片统计', path: paths.materialStatsWoodChips },
  { value: 'other', label: '粮食统计', path: paths.materialStatsOther },
  { value: 'koji', label: '酒曲统计', path: paths.materialStatsKoji },
];
const modeTitles: Record<Mode, string> = {
  today: '本日',
  week: '本周',
  month: '本月',
  detail: '详细',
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

function resolveRange(mode: Mode, range: [Dayjs, Dayjs]): { from: string; to: string } {
  const today = calendarToday();
  if (mode === 'today') return { from: today, to: today };
  if (mode === 'week') return { from: mondayOf(today), to: today };
  if (mode === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  return { from: range[0].format('YYYY-MM-DD'), to: range[1].format('YYYY-MM-DD') };
}

export default function MaterialStatsPage({ config }: { config: MaterialStatsConfig }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('today');
  const [party, setParty] = useState('');
  const [range, setRange] = useState<[Dayjs, Dayjs]>(() => {
    const today = calendarToday();
    return [dayjs(`${today.slice(0, 8)}01`), dayjs(today)];
  });

  const { from, to } = resolveRange(mode, range);
  const params: Record<string, unknown> = {
    period: 'range',
    from,
    to,
    ...(config.direction ? { direction: config.direction } : {}),
    ...(config.materialCodes?.length ? { materialCodes: config.materialCodes.join(',') } : {}),
    ...(config.excludeMaterialCodes?.length
      ? { excludeMaterialCodes: config.excludeMaterialCodes.join(',') }
      : {}),
    ...(party ? { partyCode: party } : {}),
  };

  const query = useQuery({
    queryKey: ['material-stats', config.title, params],
    queryFn: () => materialStats(params),
    refetchInterval: 60_000,
  });

  const data = query.data;
  const groups = useMemo(
    () => groupRecords(data?.records ?? []),
    [data?.records],
  );
  const activeTab =
    materialStatsTabs.find((tab) => tab.path === pathname)?.value ?? materialStatsTabs[0].value;
  const showParty = !party;
  const partyName = data?.parties.find((item) => item.code === party)?.name;

  const changeStart = (value: Dayjs | null) => {
    if (!value) return;
    setRange([value, value.isAfter(range[1]) ? value : range[1]]);
  };
  const changeEnd = (value: Dayjs | null) => {
    if (!value) return;
    setRange([value.isBefore(range[0]) ? value : range[0], value]);
  };

  let content: ReactNode = null;
  if (query.isLoading) {
    content = <Skeleton active paragraph={{ rows: 6 }} />;
  } else if (query.isError) {
    content = (
      <Alert
        type="error"
        showIcon
        title={`数据加载失败：${getApiErrorMessage(query.error)}`}
        action={<Button onClick={() => void query.refetch()}>重试</Button>}
      />
    );
  } else if ((data?.ticketCount ?? 0) === 0) {
    content = (
      <div className={styles.empty}>
        <PackageOpen size={60} strokeWidth={1.2} aria-hidden />
        <div className={styles.emptyTitle}>
          {mode === 'today'
            ? `今天还没有${config.emptySubject}${config.emptyAction}`
            : mode === 'week'
              ? `本周还没有${config.emptySubject}${config.emptyAction}`
              : mode === 'month'
                ? `本月还没有${config.emptySubject}${config.emptyAction}`
                : `这段时间没有${config.emptySubject}${config.emptyAction}`}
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
            {group.records.map((record) => (
              <div
                key={record.ticketNo}
                className={`${styles.recordRow} ${showParty ? '' : styles.recordRowNoCustomer}`}
              >
                <span className={styles.recordTime}>{recordTimeText(record, group.date)}</span>
                <span className={styles.recordPlate}>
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
                      {record.direction ? ` · ${record.direction === 'inbound' ? '入库' : '出库'}` : ''}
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
            ))}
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
          value={activeTab}
          options={materialStatsTabs.map(({ value, label }) => ({ value, label }))}
          onChange={(value) => {
            const tab = materialStatsTabs.find((item) => item.value === value);
            if (tab) navigate(tab.path);
          }}
        />
        <Segmented
          block
          size="large"
          className={styles.tabs}
          value={mode}
          options={modeOrder.map((item) => ({ value: item, label: modeTitles[item] }))}
          onChange={(value) => setMode(value as Mode)}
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
                ...(data?.parties ?? []).map((item) => ({ value: item.code, label: item.name })),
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
            {`${modeTitles[mode]}${config.summaryPrefix ? `${config.summaryPrefix}合计` : '合计'}`}
          </div>
          <div className={styles.summaryDate}>
            {rangeText(from, to)}
            {partyName ? ` · ${partyName}` : ''}
          </div>
          <div className={styles.summaryValue}>
            {formatTonnes(data?.totalNetMilliTonne ?? 0)}
            <span className={styles.summaryUnit}>吨</span>
          </div>
          <div className={styles.summaryMeta}>共 {data?.ticketCount ?? 0} 车</div>
        </section>
        {content}
      </div>
    </>
  );
}
