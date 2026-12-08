import type { WeighingRecord } from '@/components/business';
import { get, getPage, type PaginatedResult } from '@/services/api';
import type {
  DirectionTotal,
  TicketResult,
  WeighbridgeMaterial,
  WeighbridgeParty,
  WeighbridgeSite,
  WeighbridgeTicketQuery,
} from './types';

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
    ...(params.from ? { from: params.from } : {}),
    ...(params.to ? { to: params.to } : {}),
  };
}

export function fetchWeighbridgeTickets(
  params: WeighbridgeTicketQuery = {},
): Promise<PaginatedResult<TicketResult>> {
  return getPage<TicketResult>(
    '/weighbridge/tickets',
    buildTicketQueryParams({ page: 1, pageSize: 20, ...params }),
  );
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
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatShortDate(ymd: string): string {
  if (!ymd) return '-';
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[1]}月${parts[2]}日`;
}

export function getPeriodDateRange(
  mode: WeighbridgePeriodMode,
  customFrom: string,
  customTo: string,
): { from: string; to: string; label: string } {
  const today = new Date();
  const todayStr = formatLocalDate(today);

  if (mode === 'today') {
    return { from: todayStr, to: todayStr, label: formatShortDate(todayStr) };
  }
  if (mode === 'week') {
    const start = new Date(today);
    const weekday = start.getDay(); // 0=Sun..6=Sat
    const diffToMonday = weekday === 0 ? 6 : weekday - 1;
    start.setDate(start.getDate() - diffToMonday);
    const fromStr = formatLocalDate(start);
    return {
      from: fromStr,
      to: todayStr,
      label: `${formatShortDate(fromStr)} - ${formatShortDate(todayStr)}`,
    };
  }
  if (mode === 'month') {
    const fromStr = `${todayStr.slice(0, 8)}01`;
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
  if (!Number.isFinite(milliTonne)) return '0.00';
  return (milliTonne / 1000).toFixed(2);
}

function fmtShortTime(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getFullYear() <= 1970) return '-';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${hh}:${mm}`;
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
