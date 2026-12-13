import {
  beijingBusinessDateOf,
  beijingBusinessMonthStart,
  beijingBusinessToday,
  beijingClockOf,
  beijingDateOf,
  beijingMonthStart,
  beijingToday,
  formatMilliTonne2,
} from '@/features/weighbridge/time';
import type {
  MaterialDateMode,
  MaterialDirection,
  MaterialStatsDay,
  MaterialStatsDayGroup,
  MaterialStatsDirectionTotal,
  MaterialStatsMode,
  MaterialStatsRecord,
} from './types';

export const MATERIAL_MODES: { value: MaterialStatsMode; label: string }[] = [
  { value: 'today', label: '本日' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'detail', label: '详细查询' },
];

export const MODE_LABELS: Record<MaterialStatsMode, string> = {
  today: '本日',
  week: '本周',
  month: '本月',
  detail: '所选时段',
};

export const EMPTY_PREFIXES: Record<MaterialStatsMode, string> = {
  today: '今天',
  week: '本周',
  month: '本月',
  detail: '这段时间',
};

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 业务日期按北京时间（UTC+8）计算，凌晨 03:00 之前的时刻属于前一天。 */
export function businessToday(now: Date = new Date()): string {
  return beijingBusinessToday(now);
}

/** 业务日期下的本月第一天。 */
export function businessMonthStart(now: Date = new Date()): string {
  return beijingBusinessMonthStart(now);
}

/** 自然日期按北京时间（UTC+8）计算，不应用凌晨 03:00 的切分。 */
export function calendarToday(now: Date = new Date()): string {
  return beijingToday(now);
}

/** 自然日期下的本月第一天。 */
export function calendarMonthStart(now: Date = new Date()): string {
  return beijingMonthStart(now);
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

/** 业务日期区间包含的天数，用于汇总区的日均指标。 */
export function inclusiveDays(from: string, to: string): number {
  const [fromYear = 1970, fromMonth = 1, fromDay = 1] = from.split('-').map(Number);
  const [toYear = 1970, toMonth = 1, toDay = 1] = to.split('-').map(Number);
  const start = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const end = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

export function formatMaterialTonnes(milliTonne: number): string {
  return formatMilliTonne2(milliTonne);
}

/** issuedAt 的北京时间自然日期（正确处理 Z 与 +08:00）。 */
export function calendarDateOf(issuedAt: string): string {
  return beijingDateOf(issuedAt);
}

/** 业务日期：北京时间自然日期凌晨 03:00 之前归前一个业务日。 */
export function businessDateOf(issuedAt: string): string {
  return beijingBusinessDateOf(issuedAt);
}

/** 按业务日期区间过滤记录；兼容仍按自然日窗口查询的旧后端。 */
export function filterRecordsByBusinessRange(
  records: MaterialStatsRecord[],
  from: string,
  to: string,
): MaterialStatsRecord[] {
  return records.filter((record) => {
    const date = businessDateOf(record.issuedAt);
    return date >= from && date <= to;
  });
}

/** 按自然日期区间过滤记录。 */
export function filterRecordsByCalendarRange(
  records: MaterialStatsRecord[],
  from: string,
  to: string,
): MaterialStatsRecord[] {
  return records.filter((record) => {
    const date = calendarDateOf(record.issuedAt);
    return date >= from && date <= to;
  });
}

export function summarizeRecords(records: MaterialStatsRecord[]): {
  ticketCount: number;
  totalNetMilliTonne: number;
} {
  return {
    ticketCount: records.length,
    totalNetMilliTonne: records.reduce((sum, record) => sum + record.netMilliTonne, 0),
  };
}

/** 按方向汇总车次与净重；记录未带方向时回退到页面配置的单一方向。 */
export function summarizeDirection(
  records: MaterialStatsRecord[],
  fallback?: MaterialDirection,
): { inbound: MaterialStatsDirectionTotal; outbound: MaterialStatsDirectionTotal } {
  const inbound: MaterialStatsDirectionTotal = { count: 0, tonnes: 0 };
  const outbound: MaterialStatsDirectionTotal = { count: 0, tonnes: 0 };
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

export function groupRecords(
  records: MaterialStatsRecord[],
  dateMode: MaterialDateMode = 'business',
  fallbackDirection?: MaterialDirection,
  serverDays?: MaterialStatsDay[],
): MaterialStatsDayGroup[] {
  // 日期分组最新在前，组内按当天时间正序；凌晨记录从 00:xx 开始排。
  const sorted = [...records].sort((left, right) => left.issuedAt.localeCompare(right.issuedAt));
  const map = new Map<string, MaterialStatsRecord[]>();
  for (const record of sorted) {
    const key =
      record.reportDate ||
      (dateMode === 'business' ? businessDateOf(record.issuedAt) : calendarDateOf(record.issuedAt));
    const list = map.get(key) ?? [];
    list.push(record);
    map.set(key, list);
  }
  const dayMap = new Map<string, MaterialStatsDay>();
  if (serverDays) {
    for (const day of serverDays) {
      dayMap.set(day.date, day);
    }
  }
  return [...map.entries()]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([date, list]) => {
      const serverDay = dayMap.get(date);
      const flow = serverDay?.byDirection
        ? {
            inbound: {
              count: serverDay.byDirection.inbound.count,
              tonnes: serverDay.byDirection.inbound.netMilliTonne,
            },
            outbound: {
              count: serverDay.byDirection.outbound.count,
              tonnes: serverDay.byDirection.outbound.netMilliTonne,
            },
          }
        : summarizeDirection(list, fallbackDirection);
      const totalMt =
        serverDay?.netMilliTonne ?? list.reduce((sum, record) => sum + record.netMilliTonne, 0);
      return {
        date,
        label: dayLabel(date),
        total: formatMaterialTonnes(totalMt),
        inbound: flow.inbound,
        outbound: flow.outbound,
        records: list.map((record) => {
          const actualDate = calendarDateOf(record.issuedAt);
          const clock = beijingClockOf(record.issuedAt);
          return {
            ticketNo: record.ticketNo,
            siteCode: record.siteCode,
            // 业务日期跨自然日时保留实际日期，避免凌晨记录只剩时间。
            time: actualDate === date ? clock : `${shortDate(actualDate)} ${clock}`,
            plate: record.plate,
            materialName: record.materialName,
            direction: record.direction,
            customer: record.partyName || '—',
            weight: formatMaterialTonnes(record.netMilliTonne),
          };
        }),
      };
    });
}
