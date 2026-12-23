import { get, post, request } from '@/services/api';

export type CSRequestStatus = 'PENDING' | 'REJECTED' | 'APPROVED' | 'PAID' | 'WITHDRAWN';

export interface CSRequestItem {
  id: number;
  ticketNo: string;
  businessDate: string;
  materialName: string;
  grossMilliTonne?: number;
  tareMilliTonne?: number;
  deductionMilliTonne?: number;
  weightMilliTonne: number;
  unitPrice: string;
  amount: string;
}

export interface CSRequestEvent {
  id: number;
  action: string;
  actorName: string;
  message: string;
  createdAt: string;
}

export interface CSRequest {
  id: number;
  requestNo: string;
  partyCode: string;
  partyName: string;
  direction: 'inbound' | 'outbound';
  status: CSRequestStatus;
  totalCount: number;
  totalWeightMilliTonne: number;
  totalAmount: string;
  rejectReason: string;
  voucherFileIds: number[];
  createdByName: string;
  createdAt: string;
  approvedByName?: string;
  approvedAt?: string;
  paidByName?: string;
  paidAt?: string;
  items?: CSRequestItem[];
  events?: CSRequestEvent[];
}

export interface CSRequestPage {
  records: CSRequest[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CSRankings {
  customers: { key: string; name: string; count: number; weightMilliTonne: number; amount: string }[];
  materials: { key: string; name: string; count: number; weightMilliTonne: number; amount: string }[];
  sites: { key: string; name: string; count: number; weightMilliTonne: number; amount: string }[];
  datePrices: { date: string; materialName: string; unitPrice: string; count: number; weightMilliTonne: number; amount: string }[];
}

export const csRequests = (params: Record<string, unknown>) =>
  get<CSRequestPage>('/customer-settlement/requests', params);
export const csRequest = (id: number) => get<CSRequest>(`/customer-settlement/requests/${id}`);
export const csApprove = (id: number) => post<CSRequest>(`/customer-settlement/requests/${id}/approve`);
export const csReject = (id: number, reason: string) =>
  post<CSRequest>(`/customer-settlement/requests/${id}/reject`, { reason });
export const csWithdraw = (id: number) => post<CSRequest>(`/customer-settlement/requests/${id}/withdraw`);
export const csResubmit = (id: number) => post<CSRequest>(`/customer-settlement/requests/${id}/resubmit`);
export const csPay = (id: number, voucherFileIds: number[]) =>
  post<CSRequest>(`/customer-settlement/requests/${id}/pay`, { voucherFileIds });
export const csRankings = (params: Record<string, unknown>) =>
  get<CSRankings>('/customer-settlement/rankings', params);

/** 相机拍照后上传支付凭证，返回文件系统 ID。 */
export async function uploadVoucher(uri: string): Promise<number> {
  const form = new FormData();
  form.append('file', {
    uri,
    name: `voucher-${Date.now()}.jpg`,
    type: 'image/jpeg',
  } as unknown as Blob);
  form.append('businessModule', 'customer-settlement');
  form.append('remark', '客户结算支付凭证');
  const result = await request<{ id: number }>({
    url: '/system/file/upload',
    method: 'POST',
    data: form,
  });
  return result.id;
}
