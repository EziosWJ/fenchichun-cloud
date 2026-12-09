import type { TicketResult } from './types';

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
  count: number;
  netTons: string;
  items: TicketResult[];
}

function usableTimestamp(value?: string | null): value is string {
  return Boolean(value && !value.startsWith('0001-01-01'));
}

function moment(iso: string, label: WeighMomentLabel): WeighMoment {
  return {
    iso,
    date: iso.slice(0, 10),
    time: iso.slice(11, 16),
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

function finalNet(ticket: TicketResult['ticket']): string {
  if (ticket.finalNet !== undefined && ticket.finalNet !== '') return ticket.finalNet;
  const gross = Number(ticket.finalGross || 0);
  const tare = Number(ticket.finalTare || 0);
  const adjustment = Number(ticket.netAdjustment || 0);
  const net = gross - tare - adjustment;
  return Number.isFinite(net) ? net.toFixed(3) : '0.000';
}

function formatMilliTonne(milliTonne: number): string {
  const text = (Math.round(milliTonne / 10) / 100).toFixed(2);
  const [integer = '0', decimal = '00'] = text.split('.');
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimal}`;
}

export function formatDayLabel(date: string): string {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  const weekday = WEEKDAY_NAMES[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? '';
  return `${month}月${String(day).padStart(2, '0')}日 ${weekday}`.trim();
}

/** 按列表主时间分组；组内保持接口返回顺序，组间按日期倒序。 */
export function groupTicketsByDay(items: TicketResult[]): WeighSlipDayGroup[] {
  const map = new Map<string, TicketResult[]>();
  for (const item of items) {
    const date = ticketMoment(item.ticket).date;
    const list = map.get(date) ?? [];
    list.push(item);
    map.set(date, list);
  }
  return [...map.entries()]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([date, groupItems]) => {
      const netMilliTonne = groupItems.reduce(
        (sum, item) => sum + Math.round((Number(finalNet(item.ticket)) || 0) * 1000),
        0,
      );
      return {
        date,
        label: formatDayLabel(date),
        count: groupItems.length,
        netTons: formatMilliTonne(netMilliTonne),
        items: groupItems,
      };
    });
}
