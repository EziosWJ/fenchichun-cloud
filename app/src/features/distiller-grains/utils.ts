import type {
  DistillerDateMode,
  DistillerGrainsDayGroup,
  DistillerGrainsMode,
  DistillerGrainsRecord,
} from './types';

export const DISTILLER_MODES: { value: DistillerGrainsMode; label: string }[] = [
  { value: 'today', label: '本日' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'detail', label: '详细' },
];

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

const BUSINESS_CUTOVER_HOURS = 3;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 业务日期按北京时间（UTC+8）计算，凌晨 03:00 之前的时刻属于前一天。 */
export function businessToday(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + (8 - BUSINESS_CUTOVER_HOURS) * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/** 业务日期下的本月第一天。 */
export function businessMonthStart(now: Date = new Date()): string {
  return `${businessToday(now).slice(0, 8)}01`;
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

/** 业务日期所在周的周一（周一为一周开始）。 */
export function mondayOf(date: string): string {
  const weekday = weekdayOf(date);
  const mondayIndex = weekday === 0 ? 7 : weekday;
  return addDays(date, 1 - mondayIndex);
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

function timestampParts(issuedAt: string): { date: string; clock: string } {
  const [date = issuedAt.slice(0, 10), rest = issuedAt.slice(11)] = issuedAt.split('T');
  return { date, clock: rest.slice(0, 5) };
}

/** issuedAt 的自然日期（后端以 +08:00 序列化，直接取字符串避免受设备时区影响）。 */
export function calendarDateOf(issuedAt: string): string {
  return timestampParts(issuedAt).date;
}

/** 业务日期：自然日期凌晨 03:00 之前归前一个业务日。 */
export function businessDateOf(issuedAt: string): string {
  const { date, clock } = timestampParts(issuedAt);
  const hour = Number(clock.slice(0, 2));
  return hour < BUSINESS_CUTOVER_HOURS ? addDays(date, -1) : date;
}

/** 按业务日期区间过滤记录；兼容仍按自然日窗口查询的旧后端。 */
export function filterRecordsByBusinessRange(
  records: DistillerGrainsRecord[],
  from: string,
  to: string,
): DistillerGrainsRecord[] {
  return records.filter((record) => {
    const date = businessDateOf(record.issuedAt);
    return date >= from && date <= to;
  });
}

export function summarizeRecords(records: DistillerGrainsRecord[]): {
  ticketCount: number;
  totalNetMilliTonne: number;
} {
  return {
    ticketCount: records.length,
    totalNetMilliTonne: records.reduce((sum, record) => sum + record.netMilliTonne, 0),
  };
}

export function groupRecords(
  records: DistillerGrainsRecord[],
  dateMode: DistillerDateMode = 'business',
): DistillerGrainsDayGroup[] {
  const sorted = [...records].sort((left, right) => left.issuedAt.localeCompare(right.issuedAt));
  const map = new Map<string, DistillerGrainsRecord[]>();
  for (const record of sorted) {
    const key = dateMode === 'business' ? businessDateOf(record.issuedAt) : calendarDateOf(record.issuedAt);
    const list = map.get(key) ?? [];
    list.push(record);
    map.set(key, list);
  }
  return [...map.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, list]) => ({
      date,
      label: dayLabel(date),
      total: formatDistillerTonnes(
        list.reduce((sum, record) => sum + record.netMilliTonne, 0),
      ),
      records: list.map((record) => {
        const actualDate = calendarDateOf(record.issuedAt);
        const clock = timestampParts(record.issuedAt).clock;
        return {
          ticketNo: record.ticketNo,
          // 业务日期跨自然日时保留实际日期，避免凌晨记录只剩时间。
          time: actualDate === date ? clock : `${shortDate(actualDate)} ${clock}`,
          plate: record.plate,
          customer: record.partyName || '—',
          weight: formatDistillerTonnes(record.netMilliTonne),
        };
      }),
    }));
}
