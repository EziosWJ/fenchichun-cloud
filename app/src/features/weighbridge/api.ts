import type { WeighingRecord } from '@/components/business';
import { get, toPaginated, type BackendPage } from '@/services/api';
import {
  beijingClockOf,
  beijingDateOf,
  beijingMonthStart,
  beijingToday,
  formatMilliTonne2,
} from './time';
import type {
  DirectionTotal,
  PaginatedTicketResult,
  TicketDaySummary,
  TicketResult,
  TicketSummary,
  WeighbridgeMaterial,
  WeighbridgeParty,
  WeighbridgeSite,
  WeighbridgeTicketQuery,
} from './types';

interface BackendTicketPage extends BackendPage<TicketResult> {
  summary?: TicketSummary;
  days?: TicketDaySummary[];
}

function buildTicketQueryParams(params: WeighbridgeTicketQuery): Record<string, string | number | boolean> {
  return {
    ...(params.page !== undefined ? { page: params.page } : {}),
    ...(params.pageSize !== undefined ? { pageSize: params.pageSize } : {}),
    ...(params.keyword?.trim() ? { keyword: params.keyword.trim() } : {}),
    ...(params.direction ? { direction: params.direction } : {}),
    ...(params.status ? { status: params.status } : {}),
    ...(params.siteCode ? { siteCode: params.siteCode } : {}),
    ...(params.materialCode ? { materialCode: params.materialCode } : {}),
    ...(params.partyCode ? { partyCode: params.partyCode } : {}),
    ...(params.entryType ? { entryType: params.entryType } : {}),
    ...(params.businessDate !== undefined ? { businessDate: params.businessDate } : {}),
    ...(params.includeDailySummary ? { includeDailySummary: true } : {}),
    ...(params.from ? { from: params.from } : {}),
    ...(params.to ? { to: params.to } : {}),
  };
}

export async function fetchWeighbridgeTickets(
  params: WeighbridgeTicketQuery = {},
): Promise<PaginatedTicketResult> {
  const page = await get<BackendTicketPage>(
    '/weighbridge/tickets',
    buildTicketQueryParams({ page: 1, pageSize: 20, ...params }),
  );
  return {
    ...toPaginated(page),
    ...(page.summary ? { summary: page.summary } : {}),
    ...(Array.isArray(page.days) ? { days: page.days } : {}),
  };
}

export function fetchWeighbridgeTotals(
  params: Omit<WeighbridgeTicketQuery, 'page' | 'pageSize'> = {},
): Promise<DirectionTotal[]> {
  return get<DirectionTotal[]>('/weighbridge/ticket-totals', buildTicketQueryParams(params));
}

export function fetchWeighbridgeSites(): Promise<WeighbridgeSite[]> {
  return get<WeighbridgeSite[]>('/weighbridge/sites');
}

export function fetchWeighbridgeMaterials(): Promise<WeighbridgeMaterial[]> {
  return get<WeighbridgeMaterial[]>('/weighbridge/master/materials');
}

export function fetchWeighbridgeParties(): Promise<WeighbridgeParty[]> {
  return get<WeighbridgeParty[]>('/weighbridge/master/parties');
}

export type WeighbridgePeriodMode = 'today' | 'week' | 'month' | 'custom';

export function formatLocalDate(d: Date = new Date()): string {
  return beijingToday(d);
}

export function formatShortDate(ymd: string): string {
  if (!ymd) return '-';
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[1]}月${parts[2]}日`;
}

function addBeijingDays(ymd: string, days: number): string {
  const [y = 1970, m = 1, day = 1] = ymd.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, day + days));
  const yy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getPeriodDateRange(
  mode: WeighbridgePeriodMode,
  customFrom: string,
  customTo: string,
  now: Date = new Date(),
): { from: string; to: string; label: string } {
  const todayStr = beijingToday(now);

  if (mode === 'today') {
    return { from: todayStr, to: todayStr, label: formatShortDate(todayStr) };
  }
  if (mode === 'week') {
    const [y = 1970, m = 1, day = 1] = todayStr.split('-').map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    const diffToMonday = weekday === 0 ? 6 : weekday - 1;
    const fromStr = addBeijingDays(todayStr, -diffToMonday);
    return {
      from: fromStr,
      to: todayStr,
      label: `${formatShortDate(fromStr)} - ${formatShortDate(todayStr)}`,
    };
  }
  if (mode === 'month') {
    const fromStr = beijingMonthStart(now);
    return {
      from: fromStr,
      to: todayStr,
      label: `${formatShortDate(fromStr)} - ${formatShortDate(todayStr)}`,
    };
  }
  const from = customFrom || todayStr;
  const to = customTo || todayStr;
  return {
    from,
    to,
    label: from === to ? formatShortDate(from) : `${formatShortDate(from)} - ${formatShortDate(to)}`,
  };
}

export function formatMilliTonne(milliTonne: number): string {
  return formatMilliTonne2(milliTonne);
}

function fmtShortTime(iso?: string): string {
  const date = beijingDateOf(iso);
  const clock = beijingClockOf(iso);
  if (!date || !clock) return '-';
  return `${date.slice(5)} ${clock}`;
}

export function calcFinalNet(ticket: TicketResult['ticket']): string {
  if (ticket.finalNet !== undefined && ticket.finalNet !== '') {
    return ticket.finalNet;
  }
  const gross = Number(ticket.finalGross || 0);
  const tare = Number(ticket.finalTare || 0);
  const adj = Number(ticket.netAdjustment || 0);
  const net = gross - tare - adj;
  return Number.isFinite(net) ? net.toFixed(2) : '0.00';
}

export function mapTicketToRecord(item: TicketResult): WeighingRecord {
  const { ticket } = item;
  const status: WeighingRecord['status'] =
    item.status === 'void'
      ? 'voided'
      : ticket.previousTicketNo
        ? 'reopened'
        : 'valid';

  return {
    ticketNo: ticket.ticketNo,
    plateNo: ticket.plate,
    direction: ticket.direction === 'outbound' ? 'out' : 'in',
    materialName: ticket.materialName || ticket.materialCode,
    counterpartyName: ticket.partyName || '散户 / 临时主体',
    factoryName: item.siteCode,
    grossTons: ticket.finalGross,
    tareTons: ticket.finalTare,
    deductTons: ticket.netAdjustment || '0.00',
    netTons: calcFinalNet(ticket),
    weighedAt: fmtShortTime(ticket.issuedAt || ticket.secondConfirmedAt),
    status,
  };
}
