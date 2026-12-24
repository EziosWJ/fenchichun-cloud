import { get, getBlob, post, put } from '../../lib/api/client';

export type CSDirection = 'inbound' | 'outbound';
export type CSRequestStatus = 'PENDING' | 'REJECTED' | 'APPROVED' | 'PAID' | 'WITHDRAWN';

export interface CSPrice {
  priceDate: string;
  materialCode: string;
  materialName: string;
  unitPrice: string;
  unitPriceCents: number;
  createdAt: string;
}

export interface CSPricePage {
  records: CSPrice[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CSTicket {
  id: number;
  ticketNo: string;
  plate: string;
  siteCode: string;
  siteName: string;
  partyCode: string;
  partyName: string;
  materialCode: string;
  materialName: string;
  materialSpec: string;
  direction: CSDirection;
  businessDate: string;
  grossMilliTonne: number;
  tareMilliTonne: number;
  deductionMilliTonne: number;
  weightMilliTonne: number;
  settled: boolean;
  settledRequestId?: number;
  settledRequestNo?: string;
}

export interface CSTicketPage {
  records: CSTicket[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CSRequestItem {
  id: number;
  ticketId: number;
  ticketNo: string;
  plate: string;
  siteCode: string;
  materialCode: string;
  materialName: string;
  materialSpec: string;
  direction: CSDirection;
  businessDate: string;
  grossMilliTonne: number;
  tareMilliTonne: number;
  deductionMilliTonne: number;
  weightMilliTonne: number;
  unitPrice: string;
  unitPriceCents: number;
  amount: string;
  amountCents: number;
}

export interface CSRequestEvent {
  id: number;
  action: string;
  actorId?: number;
  actorName: string;
  message: string;
  createdAt: string;
}

export interface CSRequest {
  id: number;
  requestNo: string;
  partyCode: string;
  partyName: string;
  direction: CSDirection;
  status: CSRequestStatus;
  totalCount: number;
  totalWeightMilliTonne: number;
  totalAmount: string;
  totalAmountCents: number;
  rejectReason: string;
  voucherFileIds: number[];
  createdByName: string;
  createdAt: string;
  approvedByName?: string;
  approvedAt?: string;
  paidByName?: string;
  paidAt?: string;
  paymentMethod: string;
  items?: CSRequestItem[];
  events?: CSRequestEvent[];
}

export interface CSRequestPage {
  records: CSRequest[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CSRankingRow {
  key: string;
  name: string;
  count: number;
  weightMilliTonne: number;
  amount: string;
  amountCents: number;
  paidCount: number;
  paidWeightMilliTonne: number;
  paidAmount: string;
  paidAmountCents: number;
  pendingCount: number;
  pendingWeightMilliTonne: number;
  pendingAmount: string;
  pendingAmountCents: number;
}

export interface CSDatePriceRankingRow {
  date: string;
  materialCode: string;
  materialName: string;
  unitPrice: string;
  count: number;
  weightMilliTonne: number;
  amount: string;
  amountCents: number;
  paidCount: number;
  paidWeightMilliTonne: number;
  paidAmount: string;
  paidAmountCents: number;
  pendingCount: number;
  pendingWeightMilliTonne: number;
  pendingAmount: string;
  pendingAmountCents: number;
}

export interface CSRankings {
  customers: CSRankingRow[];
  materials: CSRankingRow[];
  sites: CSRankingRow[];
  datePrices: CSDatePriceRankingRow[];
}

export interface CSResubmitInput {
  ticketIds: number[];
  prices: { priceDate: string; materialCode: string; unitPrice: number }[];
}

export interface CSLedgerRow {
  key: string;
  rowType: 'charge' | 'payment';
  date: string;
  ticketNo?: string;
  plate?: string;
  requestId: number;
  requestNo: string;
  materialCode?: string;
  materialName?: string;
  materialSpec?: string;
  weightMilliTonne: number;
  unitPrice?: string;
  amountCents: number;
  amount: string;
  paidToDateCents: number;
  paidToDate: string;
  balanceCents: number;
  balance: string;
  status: string;
  paymentMethod?: string;
  remark?: string;
}

export interface CSLedgerSummary {
  chargeCount: number;
  chargeWeightMilliTonne: number;
  chargeAmountCents: number;
  chargeAmount: string;
  paymentCount: number;
  paidAmountCents: number;
  paidAmount: string;
  openingBalanceCents: number;
  openingBalance: string;
  closingBalanceCents: number;
  closingBalance: string;
  unpricedCount: number;
  balanced: boolean;
}

export interface CSLedger {
  partyCode: string;
  partyName: string;
  direction: CSDirection;
  from: string;
  to: string;
  summary: CSLedgerSummary;
  rows: CSLedgerRow[];
}

export interface CSPartyOption {
  code: string;
  name: string;
}

const base = '/customer-settlement';

export const csParties = () => get<CSPartyOption[]>(`${base}/parties`);
export const csPrices = (params: Record<string, unknown>) => get<CSPricePage>(`${base}/prices`, params);
export const csCreatePrice = (input: { priceDate: string; materialCode: string; unitPrice: number }) =>
  post<CSPrice>(`${base}/prices`, input);
export const csUpdatePrice = (input: { priceDate: string; materialCode: string; unitPrice: number }) =>
  put<CSPrice>(`${base}/prices`, input);
export const csTickets = (params: Record<string, unknown>) => get<CSTicketPage>(`${base}/tickets`, params);
export const csCreateRequest = (input: {
  partyCode: string;
  partyName?: string;
  direction: CSDirection;
  ticketIds: number[];
  prices: { priceDate: string; materialCode: string; unitPrice: number }[];
}) => post<CSRequest>(`${base}/requests`, input);
export const csRequests = (params: Record<string, unknown>) => get<CSRequestPage>(`${base}/requests`, params);
export const csRequest = (id: number) => get<CSRequest>(`${base}/requests/${id}`);
export const csWithdraw = (id: number) => post<CSRequest>(`${base}/requests/${id}/withdraw`);
export const csResubmit = (id: number, input?: CSResubmitInput) =>
  post<CSRequest>(`${base}/requests/${id}/resubmit`, input);
export const csApprove = (id: number) => post<CSRequest>(`${base}/requests/${id}/approve`);
export const csReject = (id: number, reason: string) => post<CSRequest>(`${base}/requests/${id}/reject`, { reason });
export const csPay = (id: number, voucherFileIds: number[], paymentMethod?: string) =>
  post<CSRequest>(`${base}/requests/${id}/pay`, { voucherFileIds, paymentMethod });
export const csRankings = (params: Record<string, unknown>) => get<CSRankings>(`${base}/rankings`, params);
export const csLedger = (params: Record<string, unknown>) => get<CSLedger>(`${base}/ledger`, params);
export const csLedgerExport = (params: Record<string, unknown>) => getBlob(`${base}/ledger/export`, params);
