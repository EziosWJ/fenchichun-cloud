import { generateIdempotencyKey, get, getPage, post, put } from '@/services/api';
import type { PaginatedResult } from '@/services/api';
import type {
  AccountTxn,
  BankAccount,
  Company,
  Contract,
  DashboardSummary,
  ExpenseType,
  Party,
  PartyBankAccount,
  PaymentRecord,
  PaymentRequest,
  PendingTaskItem,
  UnbilledReportItem,
  WorkflowInstance,
} from './types';

function idemConfig() {
  return { headers: { 'Idempotency-Key': generateIdempotencyKey() } };
}

export const fetchPendingApprovals = (page = 1): Promise<PaginatedResult<PendingTaskItem>> =>
  getPage<PendingTaskItem>('/workflow/tasks/pending', { page, pageSize: 20 });

export const fetchDoneApprovals = (page = 1): Promise<PaginatedResult<PendingTaskItem>> =>
  getPage<PendingTaskItem>('/workflow/tasks/done', { page, pageSize: 20 });

export const fetchWorkflowInstance = (id: number) =>
  get<WorkflowInstance>(`/workflow/instances/${id}`);

export const approveWorkflowTask = (taskId: number, comment: string) =>
  post<void>(`/workflow/tasks/${taskId}/approve`, { comment }, idemConfig());

export const rejectWorkflowTask = (taskId: number, comment: string) =>
  post<void>(`/workflow/tasks/${taskId}/reject`, { comment }, idemConfig());

export const fetchFinanceDashboard = (companyId?: number) =>
  get<DashboardSummary>('/finance/dashboard/summary', companyId ? { companyId } : undefined);

export const fetchCompanies = () => get<Company[]>('/finance/companies');
export const fetchExpenseTypes = () => get<ExpenseType[]>('/finance/expense-types', { enabledOnly: true });
export const fetchParties = () => get<Party[]>('/finance/parties');
export const fetchPartyBankAccounts = (partyId: number) =>
  get<PartyBankAccount[]>(`/finance/parties/${partyId}/bank-accounts`);

export const fetchContracts = () =>
  getPage<Contract>('/finance/contracts', { page: 1, pageSize: 50, status: 'ACTIVE' });
export const fetchContractDetail = (id: number) => get<Contract>(`/finance/contracts/${id}`);

export const fetchBankAccounts = (companyId?: number, accountType?: string) =>
  get<BankAccount[]>('/finance/bank-accounts', {
    ...(companyId ? { companyId } : {}),
    ...(accountType ? { accountType } : {}),
  });

export const fetchAccountTxns = (accountId: number, page = 1): Promise<PaginatedResult<AccountTxn>> =>
  getPage<AccountTxn>(`/finance/bank-accounts/${accountId}/txns`, { page, pageSize: 20 });

export interface PaymentRequestListParams {
  mine?: boolean;
  page?: number;
  pageSize?: number;
  keyword?: string;
  auditStatus?: string;
  payStatus?: string;
  invoiceStatus?: string;
  companyId?: number;
}

export const fetchPaymentRequests = (
  params: number | PaymentRequestListParams = 1,
): Promise<PaginatedResult<PaymentRequest>> => {
  const query: Record<string, string | number> =
    typeof params === 'number'
      ? { page: params, pageSize: 20 }
      : {
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 20,
          ...(params.mine ? { mine: 'true' } : {}),
          ...(params.keyword?.trim() ? { keyword: params.keyword.trim() } : {}),
          ...(params.auditStatus ? { auditStatus: params.auditStatus } : {}),
          ...(params.payStatus ? { payStatus: params.payStatus } : {}),
          ...(params.invoiceStatus ? { invoiceStatus: params.invoiceStatus } : {}),
          ...(params.companyId ? { companyId: params.companyId } : {}),
        };
  return getPage<PaymentRequest>('/finance/payment-requests', query);
};

export const fetchPaymentRequestDetail = (id: number) =>
  get<PaymentRequest>(`/finance/payment-requests/${id}`);

export interface PaymentRequestPayload {
  companyId: number;
  expenseTypeId: number;
  contractId?: number;
  partyId: number;
  partyBankAccountId?: number;
  amount: string;
  purpose: string;
  overBudgetReason?: string;
  submitImmediately: boolean;
}

export const createPaymentRequest = (payload: PaymentRequestPayload) =>
  post<PaymentRequest>('/finance/payment-requests', payload, idemConfig());

export const updatePaymentRequest = (id: number, payload: PaymentRequestPayload) =>
  put<PaymentRequest>(`/finance/payment-requests/${id}`, payload, idemConfig());

export const submitPaymentRequest = (id: number) =>
  post<void>(`/finance/payment-requests/${id}/submit`, undefined, idemConfig());

export const withdrawPaymentRequest = (id: number) =>
  post<void>(`/finance/payment-requests/${id}/withdraw`, undefined, idemConfig());

export const chaseRequestInvoice = (requestId: number) =>
  post<void>(`/finance/payment-requests/${requestId}/chase-invoice`);

export const cashierReturnRequest = (requestId: number, reason: string) =>
  post<void>(`/finance/payment-requests/${requestId}/cashier-return`, { reason }, idemConfig());

export const fetchCashierQueue = (page = 1,companyId?:number): Promise<PaginatedResult<PaymentRequest>> =>
  getPage<PaymentRequest>('/finance/cashier/queue', { page, pageSize: 20,companyId });

export const submitCashierPayment = (payload: {
  requestId: number;
  bankAccountId: number;
  paymentMethod: string;
  amount: string;
  payDate: string;
  billNo?: string;
  maturityDate?: string;
  remark?: string;
}) => post<{ balanceWarning: boolean }>('/finance/payment-records', payload, idemConfig());

export interface PaymentRecordListParams {
  currentMonth?:boolean;companyId?:number;
  page?: number;
  pageSize?: number;
  requestId?: number;
  bankAccountId?: number;
  bookkeepingStatus?: string;
  paymentMethod?: string;
}

export const fetchPaymentRecords = (
  params: PaymentRecordListParams = {},
): Promise<PaginatedResult<PaymentRecord>> =>
  getPage<PaymentRecord>('/finance/payment-records', {
    currentMonth:params.currentMonth, companyId:params.companyId,
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20,
    ...(params.requestId ? { requestId: params.requestId } : {}),
    ...(params.bankAccountId ? { bankAccountId: params.bankAccountId } : {}),
    ...(params.bookkeepingStatus ? { bookkeepingStatus: params.bookkeepingStatus } : {}),
    ...(params.paymentMethod ? { paymentMethod: params.paymentMethod } : {}),
  });

export const confirmBookkeeping = (recordId: number) =>
  post<PaymentRecord>(`/finance/payment-records/${recordId}/confirm-bookkeeping`, undefined, idemConfig());

export const reversePaymentRecord = (recordId: number, reason: string) =>
  post<PaymentRecord>(`/finance/payment-records/${recordId}/reverse`, { reason }, idemConfig());

export const fetchUnbilledReport = (companyId?: number) =>
  get<UnbilledReportItem[]>('/finance/reports/unbilled', companyId ? { companyId } : undefined);

export const createFinanceInvoice = (payload: {
  companyId: number;
  invoiceCode: string;
  invoiceNo: string;
  invoiceType: string;
  sellerPartyId?: number;
  sellerName: string;
  invoiceDate: string;
  amountExclTax: string;
  taxAmount: string;
  totalAmount: string;
  remark?: string;
}) => post('/finance/invoices', payload, idemConfig());
