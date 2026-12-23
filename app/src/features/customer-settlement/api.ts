import { Platform } from 'react-native';
import { get, post, request } from '@/services/api';

export type CSRequestStatus = 'PENDING' | 'REJECTED' | 'APPROVED' | 'PAID' | 'WITHDRAWN';

export interface CSRequestItem {
  id: number;
  ticketId: number;
  ticketNo: string;
  plate?: string;
  siteCode?: string;
  materialCode?: string;
  businessDate: string;
  materialName: string;
  materialSpec?: string;
  direction?: 'inbound' | 'outbound';
  grossMilliTonne?: number;
  tareMilliTonne?: number;
  deductionMilliTonne?: number;
  weightMilliTonne: number;
  unitPrice: string;
  unitPriceCents?: number;
  amount: string;
  amountCents?: number;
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
  direction: 'inbound' | 'outbound';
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
  paymentMethod?: string;
  items?: CSRequestItem[];
  events?: CSRequestEvent[];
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
  requestId: number;
  requestNo: string;
  materialName?: string;
  materialSpec?: string;
  weightMilliTonne: number;
  unitPrice?: string;
  amount: string;
  paidToDate: string;
  balance: string;
  status: string;
  paymentMethod?: string;
  remark?: string;
}

export interface CSLedger {
  partyCode: string;
  partyName: string;
  direction: 'inbound' | 'outbound';
  from: string;
  to: string;
  summary: {
    chargeCount: number;
    chargeWeightMilliTonne: number;
    chargeAmount: string;
    paymentCount: number;
    paidAmount: string;
    openingBalance: string;
    closingBalance: string;
    unpricedCount: number;
    balanced: boolean;
  };
  rows: CSLedgerRow[];
}

export interface CSRankingBreakdown {
  count: number;
  weightMilliTonne: number;
  amount: string;
  paidAmount: string;
  pendingAmount: string;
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

export const csTickets = (params: Record<string, unknown>) =>
  get<CSTicketPage>('/customer-settlement/tickets', params);
export const csPrices = (params: Record<string, unknown>) =>
  get<CSPricePage>('/customer-settlement/prices', params);
export const csRequests = (params: Record<string, unknown>) =>
  get<CSRequestPage>('/customer-settlement/requests', params);
export const csRequest = (id: number) => get<CSRequest>(`/customer-settlement/requests/${id}`);
export const csApprove = (id: number) => post<CSRequest>(`/customer-settlement/requests/${id}/approve`);
export const csReject = (id: number, reason: string) =>
  post<CSRequest>(`/customer-settlement/requests/${id}/reject`, { reason });
export const csWithdraw = (id: number) => post<CSRequest>(`/customer-settlement/requests/${id}/withdraw`);
export const csResubmit = (id: number, input?: CSResubmitInput) =>
  post<CSRequest>(`/customer-settlement/requests/${id}/resubmit`, input);
export const csPay = (id: number, voucherFileIds: number[], paymentMethod?: string) =>
  post<CSRequest>(`/customer-settlement/requests/${id}/pay`, { voucherFileIds, paymentMethod });
export const csRankings = (params: Record<string, unknown>) =>
  get<CSRankings>('/customer-settlement/rankings', params);
export const csLedger = (params: Record<string, unknown>) =>
  get<CSLedger>('/customer-settlement/ledger', params);

export interface VoucherFile {
  uri: string;
  name: string;
  type: 'image/jpeg' | 'image/png';
  blob?: Blob;
}

/** 相机拍照或相册/文件选择后上传支付凭证，返回文件系统 ID。 */
export async function uploadVoucher(file: VoucherFile): Promise<number> {
  const form = new FormData();
  if (Platform.OS === 'web' && file.blob) {
    form.append('file', file.blob, file.name);
  } else {
    form.append('file', {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as unknown as Blob);
  }
  form.append('businessModule', 'customer-settlement');
  form.append('remark', '客户结算支付凭证');
  const result = await request<{ id: number }>({
    url: '/system/file/upload',
    method: 'POST',
    data: form,
    timeout: 30000,
  });
  return result.id;
}

function inferVoucherMime(name: string): VoucherFile['type'] | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return null;
}

/** 从系统相册/文件选择 PNG/JPG 支付凭证。 */
export async function pickVoucherFiles(maxCount: number): Promise<{
  canceled: boolean;
  files: VoucherFile[];
  skipped: number;
}> {
  if (maxCount <= 0) return { canceled: false, files: [], skipped: 0 };
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') return { canceled: true, files: [], skipped: 0 };
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg';
      input.multiple = true;
      input.onchange = () => {
        const picked = Array.from(input.files ?? []);
        const files: VoucherFile[] = [];
        let skipped = 0;
        for (const file of picked) {
          if (files.length >= maxCount) {
            skipped += 1;
            continue;
          }
          if (file.type !== 'image/jpeg' && file.type !== 'image/png') {
            skipped += 1;
            continue;
          }
          files.push({
            uri: URL.createObjectURL(file),
            name: file.name || `voucher-${Date.now()}.${file.type === 'image/png' ? 'png' : 'jpg'}`,
            type: file.type,
            blob: file,
          });
        }
        resolve({ canceled: false, files, skipped });
      };
      input.oncancel = () => resolve({ canceled: true, files: [], skipped: 0 });
      input.click();
    });
  }
  const { File } = await import('expo-file-system');
  const picked = await File.pickFileAsync({
    mimeTypes: ['image/jpeg', 'image/png'],
    multipleFiles: true,
  });
  if (picked.canceled) return { canceled: true, files: [], skipped: 0 };
  const files: VoucherFile[] = [];
  let skipped = 0;
  for (const file of picked.result) {
    if (files.length >= maxCount) {
      skipped += 1;
      continue;
    }
    const extension = (file.extension || '').toLowerCase().replace(/^\./, '');
    const byExtension =
      extension === 'png' ? 'image/png' : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : null;
    const rawType = (file.type || '').toLowerCase();
    const mime =
      rawType === 'image/png' || rawType === 'image/jpeg'
        ? (rawType as VoucherFile['type'])
        : byExtension ?? inferVoucherMime(file.name || '');
    if (!mime) {
      skipped += 1;
      continue;
    }
    const fallbackExt = mime === 'image/png' ? 'png' : 'jpg';
    files.push({
      uri: file.uri,
      name: file.name || `voucher-${Date.now()}.${fallbackExt}`,
      type: mime,
    });
  }
  return { canceled: false, files, skipped };
}
