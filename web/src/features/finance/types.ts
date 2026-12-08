export type AuditStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
export type PayStatus = 'UNPAID' | 'PARTIAL_PAID' | 'PAID';
export type InvoiceStatus = 'UNINVOICED' | 'PARTIAL_INVOICED' | 'INVOICED' | 'NOT_REQUIRED';
export type AccountType = 'BANK_CURRENT' | 'CASH' | 'ACCEPTANCE_BILL';
export type PaymentMethod = 'BANK_TRANSFER' | 'CASH' | 'ACCEPTANCE_BILL';
export type BookkeepingStatus = 'UNCONFIRMED' | 'CONFIRMED';
export type InvoiceType = 'VAT_SPECIAL' | 'VAT_NORMAL' | 'VAT_DIGITAL_SPECIAL' | 'VAT_DIGITAL_NORMAL' | 'OTHER';

export interface Company {
  id: number;
  code: string;
  name: string;
  taxNo: string;
  isDefault: boolean;
  status: number;
  remark: string;
}

export interface ExpenseType {
  id: number;
  code: string;
  name: string;
  requireContract: boolean;
  defaultNoInvoice: boolean;
  sortOrder: number;
  enabled: boolean;
  remark: string;
}

export interface Party {
  id: number;
  code: string;
  name: string;
  shortName: string;
  nature: string;
  isSupplier: boolean;
  phone: string;
  address: string;
  creditCode: string;
  enabled: boolean;
}

export interface PartyBankAccount {
  id: number;
  partyId: number;
  accountName: string;
  bankName: string;
  bankAccountNo: string;
  isDefault: boolean;
  status: number;
  remark: string;
}

export interface PaymentPlan {
  id?: number;
  contractId?: number;
  stageName: string;
  planAmount: string;
  dueDate: string;
  sortOrder: number;
  remark: string;
}

export interface Contract {
  id: number;
  companyId: number;
  contractNo: string;
  title: string;
  partyId: number;
  partyName?: string;
  deptId?: number | null;
  deptName?: string;
  ownerId: number;
  ownerName?: string;
  totalAmount: string;
  signedDate?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  status: 'ACTIVE' | 'COMPLETED' | 'TERMINATED';
  attachmentFileIds: number[];
  remark: string;
  createdAt: string;
  requestedAmount: string;
  paidAmount: string;
  invoicedAmount: string;
  unbilledAmount: string;
  plans?: PaymentPlan[];
}

export interface PaymentRequest {
  id: number;
  companyId: number;
  requestNo: string;
  expenseTypeId: number;
  expenseTypeName?: string;
  contractId?: number | null;
  contractNo?: string;
  planId?: number | null;
  partyId: number;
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
  applicantId: number;
  applicantName?: string;
  deptId?: number | null;
  deptName?: string;
  currentInstanceId?: number | null;
  purpose: string;
  attachmentFileIds: number[];
  createdAt: string;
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
  contract?: {
    contractId: number;
    contractNo: string;
    title: string;
    totalAmount: string;
    paidAmount: string;
    paidRatio: number;
    invoicedAmount: string;
    unbilledAmount: string;
  };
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
  applicantId: number;
  status: string;
  comment?: string;
  actedAt?: string | null;
  createdAt: string;
  riskContext?: RiskContext;
}

export interface WorkflowNodeInput {
  stepOrder: number;
  nodeName: string;
  approverType: 'USER' | 'DEPT_LEADER' | 'ROLE';
  approverRefId?: number | null;
  approveMode: 'OR' | 'AND';
}

export interface FlowDef {
  id: number;
  flowCode: string;
  flowName: string;
  bizType: string;
  version: number;
  isActive: boolean;
  matchCondition: Record<string, unknown>;
  priority: number;
  remark: string;
  nodes: WorkflowNodeInput[];
}

export interface BankAccount {
  id: number;
  companyId: number;
  companyName?: string;
  accountName: string;
  accountNo: string;
  bankName: string;
  accountType: AccountType;
  openingBalance: string;
  currentBalance: string;
  status: number;
  remark: string;
}

export interface AccountTxn {
  id: number;
  companyId: number;
  bankAccountId: number;
  txnType: string;
  amount: string;
  balanceAfter: string;
  refType: string;
  refId?: number | null;
  bizDate: string;
  operatorId: number;
  operatorName?: string;
  remark: string;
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
  recordType: 'PAYMENT' | 'REVERSAL';
  reversalOfId?: number | null;
  paymentMethod: PaymentMethod;
  amount: string;
  payDate: string;
  billNo: string;
  maturityDate?: string | null;
  receiptFileIds: number[];
  remark: string;
  cashierId: number;
  cashierName?: string;
  bookkeepingStatus: BookkeepingStatus;
  confirmedBy?: number | null;
  confirmedAt?: string | null;
  createdAt: string;
}

export interface InvoiceAllocation {
  id: number;
  invoiceId: number;
  invoiceNo?: string;
  requestId: number;
  requestNo?: string;
  allocatedAmount: string;
  operatorId: number;
  remark: string;
  createdAt: string;
}

export interface Invoice {
  id: number;
  companyId: number;
  invoiceCode: string;
  invoiceNo: string;
  invoiceType: InvoiceType;
  sellerPartyId?: number | null;
  sellerName: string;
  sellerTaxNo: string;
  invoiceDate: string;
  amountExclTax: string;
  taxAmount: string;
  totalAmount: string;
  allocatedAmount: string;
  fileIds: number[];
  remark: string;
  allocations?: InvoiceAllocation[];
}

export interface DashboardSummary {
  balances: Array<{ accountType: AccountType; total: string; count: number }>;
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
