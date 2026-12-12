import {
  beijingClockOf,
  beijingDateOf,
  formatMilliTonne2,
  parseToMilliTonne,
} from './time';
import type { TicketDaySummary, TicketResult } from './types';

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export type WeighMomentLabel = '首磅' | '回磅' | '出单';

export interface WeighMoment {
  iso: string;
  date: string;
  time: string;
  label: WeighMomentLabel;
}

export interface WeighSlipDayGroup {
  date: string;
  label: string;
  summaryAvailable: boolean;
  count: number | null;
  voidCount: number | null;
  netTons: string | null;
  items: TicketResult[];
}

function usableTimestamp(value?: string | null): value is string {
  return Boolean(value && !value.startsWith('0001-01-01') && beijingDateOf(value));
}

function moment(iso: string, label: WeighMomentLabel): WeighMoment {
  return {
    iso,
    date: beijingDateOf(iso),
    time: beijingClockOf(iso),
    label,
  };
}

/** 列表主时间：优先回磅，其次首磅，最后退到出单时间；不伪造缺失时间。 */
export function ticketMoment(ticket: TicketResult['ticket']): WeighMoment {
  const second = ticket.secondWeighedAt ?? ticket.secondConfirmedAt;
  if (usableTimestamp(second)) return moment(second, '回磅');
  const first = ticket.firstWeighedAt ?? ticket.firstConfirmedAt;
  if (usableTimestamp(first)) return moment(first, '首磅');
  return moment(ticket.issuedAt, '出单');
}

export function ticketFinalNetMilliTonne(ticket: TicketResult['ticket']): number {
  if (ticket.finalNet !== undefined && ticket.finalNet !== '') {
    return parseToMilliTonne(ticket.finalNet);
  }
  const gross = parseToMilliTonne(ticket.finalGross);
  const tare = parseToMilliTonne(ticket.finalTare);
  const adjustment = parseToMilliTonne(ticket.netAdjustment);
  return gross - tare - adjustment;
}

export function formatDayLabel(date: string): string {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  const weekday = WEEKDAY_NAMES[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? '';
  return `${month}月${String(day).padStart(2, '0')}日 ${weekday}`.trim();
}

/**
 * 按 issuedAt 的北京时间自然日分组；
 * 组内保持接口返回顺序，组间按日期倒序；
 * 仅在服务端提供 days 汇总，或明确已加载全部记录（allLoaded=true）时才展示日合计，
 * 避免连接旧服务端分页时把局部记录误报为全天合计。
 */
export function groupTicketsByDay(
  items: TicketResult[],
  serverDays?: TicketDaySummary[],
  options?: { allLoaded?: boolean },
): WeighSlipDayGroup[] {
  const map = new Map<string, TicketResult[]>();
  for (const item of items) {
    const date = beijingDateOf(item.ticket.issuedAt) || ticketMoment(item.ticket).date;
    const list = map.get(date) ?? [];
    list.push(item);
    map.set(date, list);
  }

  const serverDayMap = new Map<string, TicketDaySummary>();
  if (serverDays) {
    for (const day of serverDays) {
      serverDayMap.set(day.date, day);
    }
  }

  return [...map.entries()]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([date, groupItems]) => {
      const serverDay = serverDayMap.get(date);
      if (serverDay) {
        const netMilliTonne =
          (serverDay.inbound?.netMilliTonne ?? 0) + (serverDay.outbound?.netMilliTonne ?? 0);
        return {
          date,
          label: formatDayLabel(date),
          summaryAvailable: true,
          count: serverDay.validCount,
          voidCount: serverDay.voidCount,
          netTons: formatMilliTonne2(netMilliTonne),
          items: groupItems,
        };
      }

      if (serverDays || options?.allLoaded !== true) {
        return {
          date,
          label: formatDayLabel(date),
          summaryAvailable: false,
          count: null,
          voidCount: null,
          netTons: null,
          items: groupItems,
        };
      }

      let validCount = 0;
      let voidCount = 0;
      let netMilliTonne = 0;
      for (const item of groupItems) {
        if (item.status === 'valid') {
          validCount += 1;
          netMilliTonne += ticketFinalNetMilliTonne(item.ticket);
        } else if (item.status === 'void') {
          voidCount += 1;
        }
      }

      return {
        date,
        label: formatDayLabel(date),
        summaryAvailable: true,
        count: validCount,
        voidCount,
        netTons: formatMilliTonne2(netMilliTonne),
        items: groupItems,
      };
    });
}
