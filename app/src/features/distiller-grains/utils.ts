import type {
  DistillerGrainsDay,
  DistillerGrainsDayGroup,
  DistillerGrainsMode,
  DistillerGrainsRecord,
  DistillerGrainsSummaryRow,
  DistillerGrainsUnit,
} from './types';

export const DISTILLER_MODES: { value: DistillerGrainsMode; label: string }[] = [
  { value: 'today', label: '本日' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'detail', label: '详细' },
];

export const MODE_UNITS: Record<DistillerGrainsMode, DistillerGrainsUnit> = {
  today: 'day',
  week: 'week',
  month: 'month',
  detail: 'day',
};

export const SUMMARY_LABELS: Record<DistillerGrainsMode, string> = {
  today: '本日出库合计',
  week: '本周出库合计',
  month: '本月出库合计',
  detail: '所选时段合计',
};

export const EMPTY_TEXTS: Record<DistillerGrainsMode, string> = {
  today: '今天还没有酒糟出厂',
  week: '本周还没有酒糟出厂',
  month: '本月还没有酒糟出厂',
  detail: '这段时间没有酒糟出厂',
};

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function localDate(offsetDays = 0): string {
  const value = new Date();
  value.setDate(value.getDate() + offsetDays);
  return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
}

export function firstOfMonth(): string {
  const value = new Date();
  return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-01`;
}

export function addDays(date: string, days: number): string {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return `${value.getUTCFullYear()}-${pad2(value.getUTCMonth() + 1)}-${pad2(value.getUTCDate())}`;
}

export function weekdayOf(date: string): number {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function shortDate(date: string): string {
  const parts = date.split('-');
  return `${Number(parts[1])}月${Number(parts[2])}日`;
}

export function dayLabel(date: string): string {
  return `${shortDate(date)} ${WEEKDAY_NAMES[weekdayOf(date)] ?? ''}`.trim();
}

export function rangeText(from: string, to: string): string {
  return from === to ? shortDate(from) : `${shortDate(from)}—${shortDate(to)}`;
}

export function formatDistillerTonnes(milliTonne: number): string {
  const text = (Math.round(milliTonne / 10) / 100).toFixed(2);
  const [integer = '0', decimal = '00'] = text.split('.');
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimal}`;
}

export function groupRecords(records: DistillerGrainsRecord[]): DistillerGrainsDayGroup[] {
  const map = new Map<string, DistillerGrainsRecord[]>();
  for (const record of records) {
    const key = record.issuedAt.slice(0, 10);
    const list = map.get(key) ?? [];
    list.push(record);
    map.set(key, list);
  }
  return [...map.entries()]
    .sort(([left], [right]) => (left < right ? 1 : -1))
    .map(([date, list]) => ({
      date,
      label: dayLabel(date),
      total: formatDistillerTonnes(
        list.reduce((sum, record) => sum + record.netMilliTonne, 0),
      ),
      records: list.map((record) => ({
        ticketNo: record.ticketNo,
        time: record.issuedAt.slice(11, 16),
        plate: record.plate,
        customer: record.partyName || '—',
        weight: formatDistillerTonnes(record.netMilliTonne),
      })),
    }));
}

export function buildDayRows(days: DistillerGrainsDay[]): DistillerGrainsSummaryRow[] {
  return days.map((day) => ({
    key: day.date,
    start: day.date,
    end: day.date,
    label: dayLabel(day.date),
    meta: `${day.ticketCount} 车`,
    weight: formatDistillerTonnes(day.netMilliTonne),
  }));
}

export function buildWeekRows(
  days: DistillerGrainsDay[],
  from: string,
  to: string,
): DistillerGrainsSummaryRow[] {
  const rows = new Map<
    string,
    DistillerGrainsSummaryRow & { ticketCount: number; netMilliTonne: number }
  >();
  for (const day of days) {
    const weekday = weekdayOf(day.date);
    const mondayIndex = weekday === 0 ? 7 : weekday;
    let start = addDays(day.date, 1 - mondayIndex);
    let end = addDays(start, 6);
    if (start < from) start = from;
    if (end > to) end = to;
    const key = start;
    const existing = rows.get(key) ?? {
      key,
      start,
      end,
      label: rangeText(start, end),
      meta: '',
      weight: '0.00',
      ticketCount: 0,
      netMilliTonne: 0,
    };
    existing.ticketCount += day.ticketCount;
    existing.netMilliTonne += day.netMilliTonne;
    existing.meta = `${existing.ticketCount} 车`;
    existing.weight = formatDistillerTonnes(existing.netMilliTonne);
    rows.set(key, existing);
  }
  return [...rows.values()]
    .sort((left, right) => left.start.localeCompare(right.start))
    .map(({ key, start, end, label, meta, weight }) => ({
      key,
      start,
      end,
      label,
      meta,
      weight,
    }));
}
