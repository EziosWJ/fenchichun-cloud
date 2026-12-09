import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  DatePicker,
  Descriptions,
  Modal,
  Segmented,
  Select,
  Skeleton,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import { CalendarDays, ChevronDown, ChevronUp, Download, PackageOpen, Printer } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { paths } from '../../config/paths';
import {
  distillerGrainsStats,
  exportDistillerGrains,
  type DistillerGrainsRecord,
} from '../../features/distiller-grains/api';
import { downloadBlob } from '../../features/analytics/download';
import {
  ticketDetail,
  ticketPrintSheet,
  type TicketPrintSheet,
  type TicketRecord,
} from '../../features/weighbridge/api';
import { formatBeijingTime } from '../../features/weighbridge/time';
import { getApiErrorMessage } from '../../lib/api/errors';
import styles from './DistillerGrainsPage.module.css';

type Mode = 'today' | 'yesterday' | 'week' | 'last-week' | 'month' | 'last-month' | 'detail';

interface RecordGroup {
  date: string;
  records: DistillerGrainsRecord[];
  ticketCount: number;
  netMilliTonne: number;
}

type StatsRow =
  | { key: string; kind: 'day'; date: string; ticketCount: number; netMilliTonne: number }
  | { key: string; kind: 'record'; date: string; record: DistillerGrainsRecord }
  | { key: string; kind: 'detail'; date: string; record: DistillerGrainsRecord };

const modeOrder: Mode[] = ['today', 'yesterday', 'week', 'last-week', 'month', 'last-month', 'detail'];
const modeTitles: Record<Mode, string> = {
  today: '本日出库',
  yesterday: '昨日出库',
  week: '本周出库',
  'last-week': '上周出库',
  month: '本月出库',
  'last-month': '上月出库',
  detail: '详细查询',
};
const modePaths: Record<Mode, string> = {
  today: paths.distillerGrainsToday,
  yesterday: paths.distillerGrainsYesterday,
  week: paths.distillerGrainsWeek,
  'last-week': paths.distillerGrainsLastWeek,
  month: paths.distillerGrainsMonth,
  'last-month': paths.distillerGrainsLastMonth,
  detail: paths.distillerGrainsDetail,
};
const emptyTitles: Record<Mode, string> = {
  today: '今天还没有酒糟出厂',
  yesterday: '昨天没有酒糟出厂',
  week: '本周还没有酒糟出厂',
  'last-week': '上周没有酒糟出厂',
  month: '本月还没有酒糟出厂',
  'last-month': '上月没有酒糟出厂',
  detail: '这段时间没有酒糟出厂',
};
const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const businessCutoverHours = 3;

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

// issuedAt 由后端按 +08:00 序列化，直接取字符串，避免受浏览器时区影响。
function timestampParts(issuedAt: string) {
  const [date = issuedAt.slice(0, 10), rest = issuedAt.slice(11)] = issuedAt.split('T');
  return { date, clock: rest.slice(0, 5) };
}

// 业务日期以凌晨 03:00 为界：00:00-02:59 仍属于前一天。
function businessDateOf(issuedAt: string) {
  const { date, clock } = timestampParts(issuedAt);
  const hour = Number(clock.slice(0, 2));
  if (!Number.isFinite(hour)) return date;
  return hour < businessCutoverHours ? dayjs(date).subtract(1, 'day').format('YYYY-MM-DD') : date;
}

function businessToday() {
  const shifted = new Date(Date.now() + (8 - businessCutoverHours) * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function businessMonthStart() {
  return `${businessToday().slice(0, 8)}01`;
}

function useNarrowViewport() {
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return narrow;
}

function modeFromPath(pathname: string): Mode {
  return modeOrder.find((mode) => pathname.startsWith(modePaths[mode])) ?? 'today';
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

function periodText(mode: Mode, from: string, to: string) {
  if (!from) return '';
  return mode === 'today' || mode === 'yesterday' ? shortDate(from) : rangeText(from, to);
}

function relativeDayLabel(date: string) {
  const today = businessToday();
  if (date === today) return '今天';
  if (date === dayjs(today).subtract(1, 'day').format('YYYY-MM-DD')) return '昨天';
  return '';
}

function inclusiveDays(from: string, to: string) {
  return Math.max(1, dayjs(to).diff(dayjs(from), 'day') + 1);
}

function groupRecords(records: DistillerGrainsRecord[]): RecordGroup[] {
  const map = new Map<string, DistillerGrainsRecord[]>();
  records.forEach((record) => {
    const key = businessDateOf(record.issuedAt);
    const list = map.get(key);
    if (list) list.push(record);
    else map.set(key, [record]);
  });
  return [...map.entries()]
    .sort(([left], [right]) => (left < right ? 1 : -1))
    .map(([date, list]) => ({
      date,
      records: list,
      ticketCount: list.length,
      netMilliTonne: list.reduce((sum, record) => sum + record.netMilliTonne, 0),
    }));
}

function recordRowKey(record: DistillerGrainsRecord) {
  return `record:${record.siteCode ?? ''}:${record.ticketNo}`;
}

function recordTimeText(record: DistillerGrainsRecord) {
  const { date: actualDate, clock } = timestampParts(record.issuedAt);
  // 凌晨 03:00 前的记录归属前一天，仍显示实际日期避免误解。
  return actualDate === businessDateOf(record.issuedAt) ? clock : `${shortDate(actualDate)} ${clock}`;
}

function weightText(value: string | null | undefined) {
  if (value == null || value === '') return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  return number.toLocaleString('zh-CN', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
}

function ticketNet(ticket: TicketRecord['ticket']) {
  if (ticket.finalNet) return weightText(ticket.finalNet);
  if (!ticket.finalGross || !ticket.finalTare) return '—';
  const net = Number(ticket.finalGross) - Number(ticket.finalTare);
  return Number.isFinite(net) ? weightText(String(net)) : '—';
}

function ticketOriginalNet(ticket: TicketRecord['ticket']) {
  if (!ticket.originalGross || !ticket.originalTare) return '—';
  const net = Number(ticket.originalGross) - Number(ticket.originalTare);
  return Number.isFinite(net) ? weightText(String(net)) : '—';
}

function entryTypeLabel(entryType?: string) {
  if (entryType === 'manual_supplement') return '人工补单';
  if (entryType === 'mobile_direct') return '手机直出';
  if (entryType === 'mobile_scan') return '手机扫码';
  return '普通单据';
}

function sourceLabel(value: string) {
  return ({ manual: '手工录入', collected: '设备采集', mobile_locked: '手机锁定' } as Record<string, string>)[value] || value || '—';
}

function MetricCard({
  label,
  value,
  unit,
  hint,
  primary = false,
}: {
  label: string;
  value: string;
  unit: string;
  hint: ReactNode;
  primary?: boolean;
}) {
  return (
    <div className={`${styles.metricCard} ${primary ? styles.metricPrimary : ''}`.trim()}>
      <span className={styles.metricLabel}>{label}</span>
      <span className={styles.metricValue}>
        {value}
        <small>{unit}</small>
      </span>
      <span className={styles.metricHint}>{hint}</span>
    </div>
  );
}

function TicketPaper({ sheet }: { sheet: TicketPrintSheet }) {
  return (
    <article className={styles.paper} aria-label={`${sheet.title}预览`}>
      <h3 className={styles.paperTitle}>{sheet.title}</h3>
      {sheet.marks.length > 0 ? (
        <div className={styles.paperMarks}>{sheet.marks.join(' · ')}</div>
      ) : (
        <div className={styles.paperMarks} aria-hidden="true">&nbsp;</div>
      )}
      <div className={styles.paperGrid}>
        {sheet.rows.map((row, rowIndex) => {
          const isWeights = row.length === 3 && row.some((field) => field.label.startsWith('净重'));
          return (
            <div key={`row-${rowIndex}`} className={`${styles.paperRow} ${isWeights ? styles.paperWeights : ''}`.trim()}>
              {row.map((field, fieldIndex) => (
                <div key={`${field.label}-${fieldIndex}`} className={styles.paperCell}>
                  <span className={styles.paperLabel}>{field.label}</span>
                  <span className={styles.paperValue}>{field.value}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className={styles.paperFoot}>
        <span>电子预览 · 内容与厂端最终单据一致</span>
        <span>1/1</span>
      </div>
    </article>
  );
}

function TicketDetailPanel({ data }: { data: TicketRecord }) {
  const ticket = data.ticket;
  const manualSupplement = ticket.entryType === 'manual_supplement';
  const netAdjustment = Number(ticket.netAdjustment ?? 0);
  const adjusted =
    ticket.originalGross !== ticket.finalGross
    || ticket.originalTare !== ticket.finalTare;

  return (
    <div className={styles.detailBody}>
      {data.status === 'void' && (
        <Alert
          type="error"
          showIcon
          title="该过磅单已作废"
          description={`${data.voidReason || '未填写作废原因'}${data.voidedBy ? ` · ${data.voidedBy}` : ''}${data.voidedAt ? ` · ${formatBeijingTime(data.voidedAt)}` : ''}`}
        />
      )}

      <div className={styles.identityRow}>
        <Typography.Text strong copyable={{ text: ticket.ticketNo }} className={styles.ticketNoText}>
          {ticket.ticketNo}
        </Typography.Text>
        <Tag color={data.status === 'valid' ? 'success' : 'error'}>
          {data.status === 'valid' ? '有效' : '作废'}
        </Tag>
        <Tag>{entryTypeLabel(ticket.entryType)}</Tag>
        {ticket.previousTicketNo && <Tag color="warning">重开单</Tag>}
        <span className={styles.identityMeta}>
          {ticket.plate} · {ticket.direction === 'inbound' ? '入厂卸货' : '出厂装货'} · {formatBeijingTime(ticket.issuedAt)}
        </span>
      </div>

      <div className={styles.detailMetrics}>
        <div className={styles.detailMetric}>
          <span>毛重</span>
          <strong>{weightText(ticket.finalGross)}<small>吨</small></strong>
        </div>
        <div className={styles.detailMetric}>
          <span>皮重</span>
          <strong>{weightText(ticket.finalTare)}<small>吨</small></strong>
        </div>
        <div className={styles.detailMetric}>
          <span>净重</span>
          <strong>{ticketNet(ticket)}<small>吨</small></strong>
        </div>
      </div>

      <section className={styles.detailSection}>
        <h3>业务信息</h3>
        <Descriptions
          size="small"
          column={{ xs: 1, sm: 2 }}
          items={[
            { key: 'material', label: '物料', children: `${ticket.materialName || '—'}${ticket.materialSpec ? ` / ${ticket.materialSpec}` : ''}（${ticket.materialCode || '—'}）` },
            { key: 'party', label: '客户（收货方）', children: `${ticket.partyName || '—'}（${ticket.partyCode || '—'}）` },
            { key: 'site', label: '出单厂区', children: data.siteCode || '—' },
            { key: 'title', label: '单据标题', children: ticket.title || '—' },
            ...(ticket.previousTicketNo
              ? [{ key: 'previous', label: '关联原单号', children: ticket.previousTicketNo }]
              : []),
          ]}
        />
      </section>

      <section className={styles.detailSection}>
        <h3>称重与出单</h3>
        <Descriptions
          size="small"
          column={{ xs: 1, sm: 2 }}
          items={[
            { key: 'first', label: '首次称重', children: formatBeijingTime(ticket.firstConfirmedAt) },
            { key: 'second', label: '二次称重', children: formatBeijingTime(ticket.secondConfirmedAt) },
            ...(manualSupplement
              ? [{ key: 'actualFirst', label: '实际首磅时间', children: formatBeijingTime(ticket.firstWeighedAt) }]
              : []),
            { key: 'issued', label: '出单时间', children: formatBeijingTime(ticket.issuedAt) },
            { key: 'source', label: '毛重／皮重来源', children: `${sourceLabel(ticket.grossSource)} / ${sourceLabel(ticket.tareSource)}` },
            { key: 'driver', label: '司机／电话', children: `${ticket.driver || '—'} / ${ticket.driverPhone || '—'}` },
            { key: 'contact', label: '联系人／电话', children: `${ticket.contactName || '—'} / ${ticket.contactPhone || '—'}` },
            { key: 'issuer', label: '出单人', children: ticket.issuerName || '—' },
          ]}
        />
      </section>

      <section className={styles.detailSection}>
        <h3>重量核对</h3>
        <div className={styles.weightTableWrap}>
          <table className={styles.weightTable}>
            <thead>
              <tr>
                <th scope="col">重量</th>
                <th scope="col">原始值（吨）</th>
                <th scope="col">最终值（吨）</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">毛重</th>
                <td>{weightText(ticket.originalGross)}</td>
                <td className={styles.finalWeight}>{weightText(ticket.finalGross)}</td>
              </tr>
              <tr>
                <th scope="row">皮重</th>
                <td>{weightText(ticket.originalTare)}</td>
                <td className={styles.finalWeight}>{weightText(ticket.finalTare)}</td>
              </tr>
              <tr>
                <th scope="row">净重</th>
                <td>{ticketOriginalNet(ticket)}</td>
                <td className={styles.finalWeight}>{ticketNet(ticket)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {adjusted && (
          <p className={styles.adjustHint}>该单据毛重或皮重经过调整，最终值以本表为准。</p>
        )}
      </section>

      {(netAdjustment !== 0 || ticket.adjustmentRemark || ticket.adjustedBy) && (
        <section className={styles.detailSection}>
          <h3>净重调整</h3>
          <Descriptions
            size="small"
            column={{ xs: 1, sm: 2 }}
            items={[
              { key: 'adjustment', label: '净重调整', children: netAdjustment === 0 ? '—' : `${weightText(ticket.netAdjustment)} 吨` },
              { key: 'mode', label: '调整方式', children: netAdjustment === 0 ? '—' : (ticket.netAdjustmentMode === 'percent' ? `按比例 ${(Number(ticket.netAdjustmentRateBp ?? 0) / 100).toFixed(2).replace(/\.?0+$/, '')}%` : '按吨') },
              { key: 'category', label: '调整类别', children: netAdjustment === 0 ? '—' : (ticket.netAdjustmentCategoryName || ticket.netAdjustmentCategory || '—') },
              { key: 'remark', label: '调整备注', children: ticket.adjustmentRemark || '—' },
              { key: 'adjustedBy', label: '调整人', children: ticket.adjustedBy || '—' },
              { key: 'adjustedAt', label: '调整时间', children: formatBeijingTime(ticket.adjustedAt) },
            ]}
          />
          {ticket.netAdjustments && ticket.netAdjustments.length > 0 && (
            <div className={styles.weightTableWrap}>
              <table className={styles.weightTable}>
                <thead>
                  <tr>
                    <th scope="col">序号</th>
                    <th scope="col">方式</th>
                    <th scope="col">折算重量（吨）</th>
                    <th scope="col">类别</th>
                    <th scope="col">备注</th>
                  </tr>
                </thead>
                <tbody>
                  {ticket.netAdjustments.map((item, index) => (
                    <tr key={`${index}:${item.category}`}>
                      <th scope="row">{index + 1}</th>
                      <td>{item.mode === 'percent' ? `按比例 ${(Number(item.rateBp ?? 0) / 100).toFixed(2).replace(/\.?0+$/, '')}%` : '按吨'}</td>
                      <td>{weightText(item.amount)}</td>
                      <td>{item.categoryName || item.category || '—'}</td>
                      <td>{item.remark || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default function DistillerGrainsPage() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const mode = modeFromPath(pathname);
  const narrow = useNarrowViewport();
  const [customer, setCustomer] = useState('');
  const [range, setRange] = useState<[Dayjs, Dayjs]>(() => [dayjs(businessMonthStart()), dayjs(businessToday())]);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [sheetTicket, setSheetTicket] = useState<DistillerGrainsRecord | null>(null);
  const [exporting, setExporting] = useState(false);

  const params: Record<string, unknown> = { period: mode === 'detail' ? 'range' : mode };
  if (customer) params.customerCode = customer;
  if (mode === 'detail') {
    params.from = range[0].format('YYYY-MM-DD');
    params.to = range[1].format('YYYY-MM-DD');
  }

  const query = useQuery({
    queryKey: ['distiller-grains', params],
    queryFn: () => distillerGrainsStats(params),
    refetchInterval: 60_000,
  });

  const data = query.data;
  const expandedRecord = useMemo(
    () => data?.records.find((record) => recordRowKey(record) === expandedKey) ?? null,
    [data?.records, expandedKey],
  );
  const expandedSiteCode = expandedRecord?.siteCode ?? '';
  const expandedTicketNo = expandedRecord?.ticketNo ?? '';
  const detailQuery = useQuery({
    queryKey: ['weighbridge', 'ticket-detail', expandedSiteCode, expandedTicketNo],
    queryFn: () => ticketDetail(expandedSiteCode, expandedTicketNo),
    enabled: Boolean(expandedRecord) && Boolean(expandedSiteCode) && Boolean(expandedTicketNo),
    staleTime: 60_000,
  });
  const sheetSiteCode = sheetTicket?.siteCode ?? '';
  const sheetTicketNo = sheetTicket?.ticketNo ?? '';
  const sheetQuery = useQuery({
    queryKey: ['weighbridge', 'ticket-print-sheet', sheetSiteCode, sheetTicketNo],
    queryFn: () => ticketPrintSheet(sheetSiteCode, sheetTicketNo),
    enabled: Boolean(sheetTicket) && Boolean(sheetSiteCode) && Boolean(sheetTicketNo),
    staleTime: 5 * 60_000,
  });

  const groups = useMemo(() => {
    const grouped = groupRecords(data?.records ?? []);
    if (grouped.length > 0) return grouped;
    // 兼容旧版接口只返回日汇总、不返回逐车记录的情况。
    return [...(data?.days ?? [])]
      .sort((left, right) => right.date.localeCompare(left.date))
      .map((day) => ({
        date: day.date,
        records: [],
        ticketCount: day.ticketCount,
        netMilliTonne: day.netMilliTonne,
      }));
  }, [data?.records, data?.days]);
  const rows = useMemo<StatsRow[]>(
    () => groups.flatMap((group) => [
      {
        key: `day:${group.date}`,
        kind: 'day' as const,
        date: group.date,
        ticketCount: group.ticketCount,
        netMilliTonne: group.netMilliTonne,
      },
      ...group.records.flatMap((record): StatsRow[] => {
        const key = recordRowKey(record);
        const recordRow: StatsRow = {
          key,
          kind: 'record',
          date: group.date,
          record,
        };
        if (key !== expandedKey) return [recordRow];
        return [
          recordRow,
          {
            key: `detail:${key}`,
            kind: 'detail',
            date: group.date,
            record,
          },
        ];
      }),
    ]),
    [groups, expandedKey],
  );
  const customerName = data?.customers.find((item) => item.code === customer)?.name;
  const title = modeTitles[mode];
  const dateText = data ? periodText(mode, data.from, data.to) : '';
  const showCustomer = !customer;
  const showCustomerColumn = showCustomer && !narrow;
  const showTicketNoColumn = !narrow;
  const ticketCount = data?.ticketCount ?? 0;
  const totalNet = data?.totalNetMilliTonne ?? 0;
  const rangeDays = data ? inclusiveDays(data.from, data.to) : 1;
  const maxRecord = data?.records.reduce<DistillerGrainsRecord | null>(
    (max, record) => (!max || record.netMilliTonne > max.netMilliTonne ? record : max),
    null,
  );
  const perTicket = ticketCount > 0 ? totalNet / ticketCount : 0;
  const perDay = totalNet / rangeDays;
  const columnCount = 4 + (showCustomerColumn ? 1 : 0) + (showTicketNoColumn ? 1 : 0);

  const toggleDetail = (record: DistillerGrainsRecord) => {
    const key = recordRowKey(record);
    setExpandedKey((current) => (current === key ? null : key));
  };
  const openSheet = (record: DistillerGrainsRecord) => setSheetTicket(record);
  const closeSheet = () => setSheetTicket(null);

  const exportExcel = async () => {
    setExporting(true);
    try {
      const blob = await exportDistillerGrains(params);
      const name = customerName ? `酒糟统计-${customerName}` : '酒糟统计';
      const from = data?.from ?? dayjs().format('YYYY-MM-DD');
      const to = data?.to ?? dayjs().format('YYYY-MM-DD');
      downloadBlob(blob, `${name}-${from}至${to}.csv`);
      message.success('已导出，可用 Excel 打开');
    }
    catch (error) {
      message.error(getApiErrorMessage(error));
    }
    finally {
      setExporting(false);
    }
  };

  const hideOnGroupRow = (row: StatsRow) => (row.kind === 'day' || row.kind === 'detail' ? { colSpan: 0 } : {});
  const renderInlineDetail = (record: DistillerGrainsRecord) => {
    const siteCode = record.siteCode ?? '';
    return (
      <div className={styles.inlineDetail}>
        <div className={styles.inlineDetailHead}>
          <div className={styles.inlineDetailIdentity}>
            <span className={styles.inlineDetailTitle}>出库详情</span>
            <span className={styles.inlineDetailMeta}>{record.plate} · {record.ticketNo}</span>
          </div>
          <Button
            type="text"
            size="small"
            icon={<ChevronUp size={15} aria-hidden="true" />}
            onClick={() => setExpandedKey(null)}
          >
            收起
          </Button>
        </div>
        {!siteCode ? (
          <Alert
            type="warning"
            showIcon
            title="缺少出单厂区信息"
            description="该记录没有厂区编码，暂时无法读取过磅单详情。请刷新列表后重试。"
          />
        ) : detailQuery.isLoading ? (
          <Skeleton active paragraph={{ rows: 6 }} />
        ) : detailQuery.isError ? (
          <Alert
            type="error"
            showIcon
            title={`详情加载失败：${getApiErrorMessage(detailQuery.error)}`}
            action={<Button onClick={() => void detailQuery.refetch()}>重试</Button>}
          />
        ) : detailQuery.data ? (
          <TicketDetailPanel data={detailQuery.data} />
        ) : null}
      </div>
    );
  };
  const columns: ColumnsType<StatsRow> = [
    {
      title: '时间',
      key: 'time',
      width: narrow ? 96 : 156,
      onCell: (row) => (row.kind === 'day' || row.kind === 'detail' ? { colSpan: columnCount } : {}),
      render: (_, row) => {
        if (row.kind === 'day') {
          const badge = relativeDayLabel(row.date);
          return (
            <div className={styles.dayHeader}>
              <span className={styles.dayTitle}>
                <CalendarDays size={16} aria-hidden="true" />
                <span>{dayText(row.date)}</span>
                {badge && <Tag color={badge === '今天' ? 'processing' : 'default'}>{badge}</Tag>}
              </span>
              <span className={styles.dayTotal}>
                <strong>{formatTonnes(row.netMilliTonne)}</strong> 吨
                <span className={styles.dayDivider} aria-hidden="true">·</span>
                出库 {row.ticketCount} 车
              </span>
            </div>
          );
        }
        if (row.kind === 'detail') return renderInlineDetail(row.record);
        return <span className={styles.timeCell}>{recordTimeText(row.record)}</span>;
      },
    },
    {
      title: '车牌',
      key: 'plate',
      width: narrow ? 108 : 128,
      onCell: hideOnGroupRow,
      render: (_, row) => (
        row.kind === 'record' ? (
          <div className={styles.plateCell}>
            <span className={`${styles.directionTag} ${styles.directionOut}`}>出库</span>
            <span className="plateBadge">{row.record.plate}</span>
            {narrow && showCustomer && (
              <span className={styles.mobileCustomer}>{row.record.partyName || '—'}</span>
            )}
          </div>
        ) : null
      ),
    },
    ...(showCustomerColumn
      ? [{
        title: '客户',
        key: 'customer',
        width: 220,
        onCell: hideOnGroupRow,
        render: (_: unknown, row: StatsRow) => (
          row.kind === 'record'
            ? <span className={styles.customerCell}>{row.record.partyName || '—'}</span>
            : null
        ),
      }]
      : []),
    ...(showTicketNoColumn
      ? [{
        title: '单号',
        key: 'ticketNo',
        width: 200,
        onCell: hideOnGroupRow,
        render: (_: unknown, row: StatsRow) => (
          row.kind === 'record' ? <span className={styles.ticketNoCell}>{row.record.ticketNo}</span> : null
        ),
      }]
      : []),
    {
      title: '净重（吨）',
      key: 'net',
      width: narrow ? 100 : 132,
      align: 'right',
      onCell: hideOnGroupRow,
      render: (_, row) => (
        row.kind === 'record'
          ? <span className={styles.netCell}>{formatTonnes(row.record.netMilliTonne)}</span>
          : null
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: narrow ? 120 : 156,
      align: 'right',
      onCell: hideOnGroupRow,
      render: (_, row) => {
        if (row.kind !== 'record') return null;
        const expanded = row.key === expandedKey;
        return (
          <div className={styles.rowActions}>
            <Button
              type="link"
              size="small"
              icon={narrow ? undefined : (expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />)}
              title={`${expanded ? '收起' : '展开'} ${row.record.plate} 详情`}
              onClick={() => toggleDetail(row.record)}
            >
              {expanded ? '收起' : '详情'}
            </Button>
            <Button
              type="link"
              size="small"
              icon={narrow ? undefined : <Printer size={14} aria-hidden="true" />}
              title={`查看 ${row.record.plate} 过磅单`}
              onClick={() => openSheet(row.record)}
            >
              磅单
            </Button>
          </div>
        );
      },
    },
  ];

  let content: ReactNode = null;
  if (query.isLoading) {
    content = (
      <div className={styles.loadingCard}>
        <Skeleton active paragraph={{ rows: 8 }} />
      </div>
    );
  } else if (query.isError) {
    content = (
      <Alert
        type="error"
        showIcon
        title={`数据加载失败：${getApiErrorMessage(query.error)}`}
        action={<Button onClick={() => void query.refetch()}>重试</Button>}
      />
    );
  } else if (ticketCount === 0) {
    content = (
      <div className={styles.empty}>
        <PackageOpen size={42} strokeWidth={1.3} aria-hidden="true" />
        <div className={styles.emptyTitle}>{emptyTitles[mode]}</div>
        <div className={styles.emptyHint}>有新的酒糟出厂过磅单后会自动显示</div>
      </div>
    );
  } else {
    content = (
      <section className={styles.recordsCard} aria-label="每日出库单据">
        <header className={styles.recordsHeader}>
          <div>
            <h2 className={styles.recordsTitle}>每日出库单据</h2>
            <p className={styles.recordsHint}>按业务日分组，直接展开每车记录；可查看详情或打印过磅单。</p>
          </div>
          <div className={styles.recordsMeta}>
            <span><strong>{groups.length}</strong> 个出库日</span>
            <span>出库 <strong>{ticketCount}</strong> 车</span>
          </div>
        </header>
        <Table<StatsRow>
          className={styles.table}
          rowKey="key"
          columns={columns}
          dataSource={rows}
          pagination={false}
          size="middle"
          rowClassName={(row) => (row.kind === 'day' ? styles.dayRow : row.kind === 'detail' ? styles.detailRow : styles.recordRow)}
          scroll={{ x: narrow ? 424 : showCustomer ? 992 : 772 }}
        />
      </section>
    );
  }

  const sheet = sheetQuery.data;

  return (
    <>
      <PageHeader
        title="酒糟统计"
        description="按业务日（每日 03:00 切日）查看酒糟出厂车次、净重与逐车过磅单。"
        extra={(
          <Button
            type="primary"
            icon={<Download size={16} aria-hidden="true" />}
            onClick={() => void exportExcel()}
            loading={exporting}
            disabled={!data || ticketCount === 0}
          >
            导出 Excel
          </Button>
        )}
      />
      <div className={styles.page}>
        <div className={styles.toolbar}>
          <Segmented
            className={styles.tabs}
            value={mode}
            options={modeOrder.map((item) => ({ value: item, label: modeTitles[item] }))}
            onChange={(value) => navigate(modePaths[value as Mode])}
          />
          <div className={styles.filters}>
            <div className={styles.filterField}>
              <span className={styles.filterLabel}>客户</span>
              <Select
                aria-label="客户"
                className={styles.customer}
                value={customer}
                options={[
                  { value: '', label: '全部客户' },
                  ...(data?.customers ?? []).map((item) => ({ value: item.code, label: item.name })),
                ]}
                onChange={setCustomer}
              />
            </div>
            {mode === 'detail' && (
              <div className={styles.filterField}>
                <span className={styles.filterLabel}>日期范围</span>
                <DatePicker.RangePicker
                  className={styles.range}
                  value={range}
                  allowClear={false}
                  format="YYYY-MM-DD"
                  placeholder={['开始日期', '结束日期']}
                  onChange={(values) => {
                    if (values?.[0] && values[1]) setRange([values[0], values[1]]);
                  }}
                />
              </div>
            )}
          </div>
        </div>

        <div className={styles.metrics}>
          <MetricCard
            primary
            label={mode === 'detail' ? '所选时段出库净重' : `${title}净重`}
            value={formatTonnes(totalNet)}
            unit="吨"
            hint={(
              <>
                {dateText}
                {customerName ? ` · ${customerName}` : ''}
              </>
            )}
          />
          <MetricCard
            label="出库车次"
            value={String(ticketCount)}
            unit="车"
            hint={`覆盖 ${groups.length} 个出库业务日`}
          />
          <MetricCard
            label={rangeDays > 1 ? '日均净重' : '最高单车'}
            value={rangeDays > 1 ? formatTonnes(perDay) : (maxRecord ? formatTonnes(maxRecord.netMilliTonne) : '—')}
            unit="吨"
            hint={rangeDays > 1 ? `按 ${rangeDays} 个日历日计算` : (maxRecord ? `${maxRecord.plate} · ${maxRecord.partyName || '—'}` : '—')}
          />
          <MetricCard
            label="单均净重"
            value={formatTonnes(perTicket)}
            unit="吨"
            hint={ticketCount > 0 ? `按 ${ticketCount} 车计算` : '暂无出库'}
          />
        </div>

        {content}
      </div>

      <Modal
        open={sheetTicket !== null}
        onCancel={closeSheet}
        width={920}
        destroyOnHidden
        className={styles.ticketModal}
        title={sheetTicket ? `过磅单 · ${sheetTicket.ticketNo}` : '过磅单'}
        footer={(
          <div className={styles.modalFooter}>
            <Button onClick={closeSheet}>关闭</Button>
            <Button
              type="primary"
              icon={<Printer size={15} aria-hidden="true" />}
              disabled={!sheet}
              loading={sheetQuery.isLoading}
              onClick={() => window.print()}
            >
              打印过磅单
            </Button>
          </div>
        )}
      >
        {sheetTicket && !sheetTicket.siteCode && (
          <Alert
            type="warning"
            showIcon
            title="缺少出单厂区信息"
            description="该记录没有厂区编码，暂时无法读取过磅单。请刷新列表后重试。"
          />
        )}
        {sheetTicket && sheetTicket.siteCode && (
          sheetQuery.isLoading ? (
            <Skeleton active paragraph={{ rows: 6 }} />
          ) : sheetQuery.isError ? (
            <Alert
              type="error"
              showIcon
              title={`过磅单加载失败：${getApiErrorMessage(sheetQuery.error)}`}
              action={<Button onClick={() => void sheetQuery.refetch()}>重试</Button>}
            />
          ) : sheet ? (
            <div className={styles.sheetPanel}>
              <div className={styles.sheetMeta}>
                <span>{sheetTicket.plate}</span>
                <span>{sheetTicket.partyName || '—'}</span>
                <span>{formatTonnes(sheetTicket.netMilliTonne)} 吨</span>
              </div>
              <TicketPaper sheet={sheet} />
              <p className={styles.sheetHint}>内容与厂端最终打印单据一致，点击“打印过磅单”按 A4 横向打印。</p>
            </div>
          ) : null
        )}
      </Modal>

      {sheetTicket && sheet && createPortal(
        <div className={styles.printLayer} aria-hidden="true">
          <TicketPaper sheet={sheet} />
        </div>,
        document.body,
      )}
    </>
  );
}
