export type AuditStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
export type PayStatus = 'UNPAID' | 'PARTIAL_PAID' | 'PAID';
export type InvoiceStatus = 'UNINVOICED' | 'PARTIAL_INVOICED' | 'INVOICED' | 'NOT_REQUIRED';
export type AccountType = 'BANK_CURRENT' | 'CASH' | 'ACCEPTANCE_BILL';
export type PaymentMethod = 'BANK_TRANSFER' | 'CASH' | 'ACCEPTANCE_BILL';
export type BookkeepingStatus = 'UNCONFIRMED' | 'CONFIRMED';
export type RecordType = 'PAYMENT' | 'REVERSAL';
export type InvoiceType =
  | 'VAT_SPECIAL'
  | 'VAT_NORMAL'
  | 'VAT_DIGITAL_SPECIAL'
  | 'VAT_DIGITAL_NORMAL'
  | 'OTHER';

export interface Company {
  id: number;
  code: string;
  name: string;
  isDefault: boolean;
}

export interface ExpenseType {
  id: number;
  code: string;
  name: string;
  requireContract: boolean;
  defaultNoInvoice: boolean;
}

export interface Party {
  id: number;
  code: string;
  name: string;
}

export interface PartyBankAccount {
  id: number;
  partyId: number;
  accountName: string;
  bankName: string;
  bankAccountNo: string;
  isDefault: boolean;
  status: number;
  remark?: string;
}

export interface PaymentPlan {
  id: number;
  contractId: number;
  stageName: string;
  planAmount: string;
  dueDate: string;
  sortOrder: number;
  remark?: string;
}

export interface Contract {
  id: number;
  companyId: number;
  contractNo: string;
  title: string;
  partyId: number;
  partyName?: string;
  deptId?: number;
  deptName?: string;
  ownerId?: number;
  ownerName?: string;
  totalAmount: string;
  signedDate?: string;
  startDate?: string;
  endDate?: string;
  status?: string;
  remark?: string;
  requestedAmount?: string;
  paidAmount: string;
  invoicedAmount?: string;
  unbilledAmount: string;
  plans?: PaymentPlan[];
}

export interface BankAccount {
  id: number;
  companyId: number;
  companyName?: string;
  accountName: string;
  accountNo?: string;
  bankName?: string;
  accountType: AccountType;
  openingBalance?: string;
  currentBalance: string;
  status?: number;
  remark?: string;
}

export interface AccountTxn {
  id: number;
  companyId: number;
  bankAccountId: number;
  txnType: string;
  amount: string;
  balanceAfter: string;
  refType?: string;
  refId?: number;
  bizDate: string;
  operatorId: number;
  operatorName?: string;
  remark?: string;
  createdAt: string;
}

export interface PaymentRecord {
  id: number;
  requestId: number;
  requestNo?: string;
  payeeName?: string;
  companyId: number;
  bankAccountId: number;
  bankAccountName?: string;
  recordType: RecordType;
  reversalOfId?: number;
  paymentMethod: PaymentMethod;
  amount: string;
  payDate: string;
  billNo?: string;
  maturityDate?: string;
  remark?: string;
  cashierId: number;
  cashierName?: string;
  bookkeepingStatus: BookkeepingStatus;
  confirmedBy?: number;
  confirmedAt?: string;
  lockedAt?: string;
  createdAt: string;
}

export interface InvoiceAllocationItem {
  id: number;
  invoiceId: number;
  invoiceCode?: string;
  invoiceNo?: string;
  sellerName?: string;
  invoiceDate?: string;
  invoiceTotal?: string;
  requestId: number;
  requestNo?: string;
  allocatedAmount: string;
  remark?: string;
  createdAt: string;
}

export interface WorkflowTask {
  id: number;
  instanceId: number;
  stepOrder: number;
  nodeName: string;
  assigneeId: number;
  assigneeName?: string;
  status: string;
  comment?: string;
  actedAt?: string;
  createTime: string;
}

export interface WorkflowInstance {
  id: number;
  flowDefId: number;
  flowVersion: number;
  bizType: string;
  bizId: number;
  applicantId: number;
  currentStep: number;
  status: string;
  startedAt: string;
  finishedAt?: string;
  tasks?: WorkflowTask[];
}

export interface ContractRiskBrief {
  contractId: number;
  contractNo: string;
  title: string;
  totalAmount: string;
  paidAmount: string;
  paidRatio: number;
  invoicedAmount: string;
  unbilledAmount: string;
}

export interface PaymentRequest {
  id: number;
  companyId: number;
  companyName?: string;
  requestNo: string;
  expenseTypeId?: number;
  expenseTypeName?: string;
  contractId?: number;
  contractNo?: string;
  partyId?: number;
  payeeNameSnapshot: string;
  payeeBankSnapshot: string;
  payeeAccountSnapshot: string;
  amount: string;
  paidAmount: string;
  invoicedAmount: string;
  isOverBudget: boolean;
  overBudgetReason: string;
  auditStatus: AuditStatus;
  payStatus: PayStatus;
  invoiceStatus: InvoiceStatus;
  applicantId?: number;
  applicantName?: string;
  deptName?: string;
  currentInstanceId?: number;
  purpose: string;
  createdAt: string;
  paymentRecords?: PaymentRecord[];
  invoiceAllocations?: InvoiceAllocationItem[];
  workflowInstance?: WorkflowInstance;
  contractBrief?: ContractRiskBrief;
}

export interface RiskContext {
  requestNo: string;
  companyName: string;
  expenseTypeName: string;
  partyName: string;
  payeeBank: string;
  payeeAccount: string;
  applicantName: string;
  deptName: string;
  purpose: string;
  requestAmount: string;
  isOverBudget: boolean;
  overBudgetReason: string;
  contract?: ContractRiskBrief;
  partyGlobal: {
    paidAmount: string;
    invoicedAmount: string;
    unbilledAmount: string;
  };
}

export interface PendingTaskItem {
  taskId: number;
  instanceId: number;
  stepOrder: number;
  nodeName: string;
  bizType: string;
  bizId: number;
  applicantId?: number;
  status: string;
  comment?: string;
  actedAt?: string;
  createdAt: string;
  riskContext?: RiskContext;
}

export interface DashboardSummary {
  balances: { accountType: AccountType; total: string; count: number }[];
  monthPaidAmount: string;
  totalUnbilled: string;
  pendingCashierCount: number;
  duePlanCount: number;
}

export interface UnbilledReportItem {
  partyId: number;
  partyName: string;
  paidAmount: string;
  invoicedAmount: string;
  unbilledAmount: string;
  requestCount: number;
}

export interface ParsedInvoiceQr {
  invoiceType: InvoiceType;
  invoiceCode: string;
  invoiceNo: string;
  amountExclTax: string;
  invoiceDate: string;
}
