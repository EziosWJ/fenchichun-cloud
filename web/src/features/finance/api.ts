import { del, get, getBlob, getPage, patch, post, put } from '../../lib/api/client';
import type { PaginatedResult } from '../../types/api';
import type {
  AccountTxn,
  BankAccount,
  Company,
  Contract,
  DashboardSummary,
  ExpenseType,
  FlowDef,
  Invoice,
  InvoiceAllocation,
  Party,
  PartyBankAccount,
  PaymentPlan,
  PaymentRecord,
  PaymentRequest,
  PendingTaskItem,
  UnbilledReportItem,
  WorkflowNodeInput,
} from './types';

function idemHeaders() {
  // getRandomValues 在普通 HTTP 的局域网地址上同样可用。
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const key = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return { headers: { 'Idempotency-Key': key } };
}

export const listCompanies = () => get<Company[]>('/finance/companies');
export const saveCompany = (data: Partial<Company>, id?: number) =>
  id ? put<Company>(`/finance/companies/${id}`, data) : post<Company>('/finance/companies', data);

export const listExpenseTypes = (enabledOnly = false) =>
  get<ExpenseType[]>('/finance/expense-types', enabledOnly ? { enabledOnly: true } : undefined);
export const saveExpenseType = (data: Partial<ExpenseType>, id?: number) =>
  id ? put<ExpenseType>(`/finance/expense-types/${id}`, data) : post<ExpenseType>('/finance/expense-types', data);

export const listParties = (keyword?: string) => get<Party[]>('/finance/parties', keyword ? { keyword } : undefined);
export const createParty = (data: { name: string; phone?: string; creditCode?: string }) =>
  post<Party>('/finance/parties', data);
export const listPartyBankAccounts = (partyId: number) =>
  get<PartyBankAccount[]>(`/finance/parties/${partyId}/bank-accounts`);
export const savePartyBankAccount = (partyId: number, data: Partial<PartyBankAccount>, id?: number) =>
  id
    ? put<PartyBankAccount>(`/finance/parties/${partyId}/bank-accounts/${id}`, data)
    : post<PartyBankAccount>(`/finance/parties/${partyId}/bank-accounts`, data);
export const deletePartyBankAccount = (partyId: number, id: number) =>
  del<void>(`/finance/parties/${partyId}/bank-accounts/${id}`);

export const listContracts = (params: Record<string, unknown>): Promise<PaginatedResult<Contract>> =>
  getPage<Contract>('/finance/contracts', params);
export const getContract = (id: number) => get<Contract>(`/finance/contracts/${id}`);
export const saveContract = (data: Record<string, unknown>, id?: number) =>
  id ? put<Contract>(`/finance/contracts/${id}`, data) : post<Contract>('/finance/contracts', data);
export const replacePaymentPlans = (contractId: number, plans: PaymentPlan[]) =>
  post<PaymentPlan[]>(`/finance/contracts/${contractId}/plans`, { plans });
export const updateContractStatus = (contractId: number, status: string) =>
  patch<void>(`/finance/contracts/${contractId}/status`, { status });

export const listPaymentRequests = (params: Record<string, unknown>): Promise<PaginatedResult<PaymentRequest>> =>
  getPage<PaymentRequest>('/finance/payment-requests', params);
export const getPaymentRequest = (id: number) => get<PaymentRequest>(`/finance/payment-requests/${id}`);
export const savePaymentRequest = (data: Record<string, unknown>, id?: number) =>
  id
    ? put<PaymentRequest>(`/finance/payment-requests/${id}`, data)
    : post<PaymentRequest>('/finance/payment-requests', data, idemHeaders());
export const submitPaymentRequest = (id: number) =>
  post<void>(`/finance/payment-requests/${id}/submit`, undefined, idemHeaders());
export const withdrawPaymentRequest = (id: number) =>
  post<void>(`/finance/payment-requests/${id}/withdraw`);
export const setRequestInvoiceRequired = (id: number, required: boolean) =>
  patch<void>(`/finance/payment-requests/${id}/invoice-required`, { required });
export const chaseInvoice = (id: number) =>
  post<void>(`/finance/payment-requests/${id}/chase-invoice`);

export const listPendingTasks = (params: Record<string, unknown>): Promise<PaginatedResult<PendingTaskItem>> =>
  getPage<PendingTaskItem>('/workflow/tasks/pending', params);
export const listDoneTasks = (params: Record<string, unknown>): Promise<PaginatedResult<PendingTaskItem>> =>
  getPage<PendingTaskItem>('/workflow/tasks/done', params);
export const approveTask = (taskId: number, comment: string) =>
  post<void>(`/workflow/tasks/${taskId}/approve`, { comment }, idemHeaders());
export const rejectTask = (taskId: number, comment: string) =>
  post<void>(`/workflow/tasks/${taskId}/reject`, { comment }, idemHeaders());

export const listFlows = (params: Record<string, unknown>): Promise<PaginatedResult<FlowDef>> =>
  getPage<FlowDef>('/workflow/flows', params);
export const saveFlow = (
  data: { flowCode: string; flowName: string; bizType: string; isActive: boolean; matchCondition: Record<string, unknown>; priority: number; remark: string; nodes: WorkflowNodeInput[] },
  id?: number,
) => (id ? put<FlowDef>(`/workflow/flows/${id}`, data) : post<FlowDef>('/workflow/flows', data));
export const setFlowActive = (id: number, isActive: boolean) =>
  patch<void>(`/workflow/flows/${id}/active`, { isActive });

export const listBankAccounts = (params?: Record<string, unknown>) => get<BankAccount[]>('/finance/bank-accounts', params);
export const saveBankAccount = (data: Record<string, unknown>, id?: number) =>
  id ? put<BankAccount>(`/finance/bank-accounts/${id}`, data) : post<BankAccount>('/finance/bank-accounts', data);
export const recordBankReceipt = (id: number, data: { amount: string; bizDate: string; remark: string }) =>
  post<AccountTxn>(`/finance/bank-accounts/${id}/receipt`, data, idemHeaders());
export const transferBankAccounts = (data: { fromAccountId: number; toAccountId: number; amount: string; bizDate: string; remark: string }) =>
  post<void>('/finance/bank-accounts/transfer', data, idemHeaders());
export const listAccountTxns = (id: number, params: Record<string, unknown>): Promise<PaginatedResult<AccountTxn>> =>
  getPage<AccountTxn>(`/finance/bank-accounts/${id}/txns`, params);

export const listCashierQueue = (params: Record<string, unknown>): Promise<PaginatedResult<PaymentRequest>> =>
  getPage<PaymentRequest>('/finance/cashier/queue', params);
export const cashierReturnRequest = (id: number, reason: string) =>
  post<void>(`/finance/payment-requests/${id}/cashier-return`, { reason });
export const listPaymentRecords = (params: Record<string, unknown>): Promise<PaginatedResult<PaymentRecord>> =>
  getPage<PaymentRecord>('/finance/payment-records', params);
export const createPaymentRecord = (data: Record<string, unknown>) =>
  post<{ record: PaymentRecord; balanceWarning: boolean }>('/finance/payment-records', data, idemHeaders());
export const confirmBookkeeping = (id: number) =>
  post<PaymentRecord>(`/finance/payment-records/${id}/confirm-bookkeeping`);
export const reversePaymentRecord = (id: number, reason: string) =>
  post<PaymentRecord>(`/finance/payment-records/${id}/reverse`, { reason }, idemHeaders());

export const listInvoices = (params: Record<string, unknown>): Promise<PaginatedResult<Invoice>> =>
  getPage<Invoice>('/finance/invoices', params);
export const getInvoice = (id: number) => get<Invoice>(`/finance/invoices/${id}`);
export const saveInvoice = (data: Record<string, unknown>, id?: number) =>
  id ? put<Invoice>(`/finance/invoices/${id}`, data) : post<Invoice>('/finance/invoices', data);
export const deleteInvoice = (id: number) => del<void>(`/finance/invoices/${id}`);
export const allocateInvoice = (invoiceId: number, items: Array<{ requestId: number; allocatedAmount: string; remark?: string }>) =>
  post<InvoiceAllocation[]>(`/finance/invoices/${invoiceId}/allocations`, { items }, idemHeaders());
export const deleteInvoiceAllocation = (allocId: number) => del<void>(`/finance/invoice-allocations/${allocId}`);

export const getDashboardSummary = (companyId?: number) =>
  get<DashboardSummary>('/finance/dashboard/summary', companyId ? { companyId } : undefined);
export const listUnbilledReport = (companyId?: number) =>
  get<UnbilledReportItem[]>('/finance/reports/unbilled', companyId ? { companyId } : undefined);

export async function downloadBookkeepingExcel(companyId?: number): Promise<void> {
  const blob = await getBlob('/finance/exports/bookkeeping', companyId ? { companyId } : undefined);
  triggerDownload(blob, `记账明细_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function downloadUnbilledExcel(companyId?: number): Promise<void> {
  const blob = await getBlob('/finance/exports/unbilled', companyId ? { companyId } : undefined);
  triggerDownload(blob, `欠票台账_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
