import type { QueryClient } from '@tanstack/react-query';
import { get, getBlob, getPage, post } from '../../lib/api/client';
import type {
  CreateCustomerAccountInput,
  CreateCustomerAccountResult,
  Ledger,
  PaymentEvent,
  PriceRecord,
  ReceiptsResponse,
} from './types';

export function createIdempotencyKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function invalidateSettlementQueries(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) =>
      typeof query.queryKey[0] === 'string' && query.queryKey[0].startsWith('dg-'),
  });
}

export const ledger = (params: Record<string, unknown>) =>
  get<Ledger>('/grain-settlement/ledger', params);

export const proof = (id: number) => get<{ proof: string }>('/grain-settlement/proofs/' + id);

export const paymentEvents = (id: number) =>
  get<PaymentEvent[]>('/grain-settlement/payments/' + id + '/events');

export const receipts = (params: Record<string, unknown>) =>
  get<ReceiptsResponse>('/grain-settlement/receipts', params);

export const priceHistory = (params: Record<string, unknown>) =>
  getPage<PriceRecord>('/grain-settlement/price-history', params);

export const execute = (input: Record<string, unknown>) =>
  post('/grain-settlement/commands', input, {
    headers: { 'Idempotency-Key': createIdempotencyKey() },
  });

export const createCustomerAccount = (
  input: CreateCustomerAccountInput,
  idempotencyKey?: string,
) =>
  post<CreateCustomerAccountResult>('/grain-settlement/customer-accounts', input, {
    headers: { 'Idempotency-Key': idempotencyKey ?? createIdempotencyKey() },
  });

export async function downloadSummaryExcel(params: Record<string, unknown>): Promise<void> {
  const blob = await getBlob('/grain-settlement/exports/summary', params);
  triggerDownload(blob, `酒糟客户账务汇总_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function downloadTicketsExcel(params: Record<string, unknown>): Promise<void> {
  const blob = await getBlob('/grain-settlement/exports/tickets', params);
  triggerDownload(blob, `酒糟结算磅单明细_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function downloadReceiptsExcel(params: Record<string, unknown>): Promise<void> {
  const blob = await getBlob('/grain-settlement/exports/receipts', params);
  triggerDownload(blob, `酒糟实收银行流水_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function downloadStatementExcel(
  params: { party: string; partyName: string; from?: string; to?: string; ticketIds?: number[] },
): Promise<void> {
  const query: Record<string, unknown> = { party: params.party };
  if (params.from) query.from = params.from;
  if (params.to) query.to = params.to;
  if (params.ticketIds?.length) query.ticketIds = params.ticketIds.join(',');
  const blob = await getBlob('/grain-settlement/exports/statement', query);
  triggerDownload(blob, `酒糟对账单_${params.partyName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
