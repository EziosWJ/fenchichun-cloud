export interface Access {
  customer: boolean;
  owner: boolean;
  confirm: boolean;
  finance: boolean;
  admin: boolean;
  party: string;
}
export interface Party {
  code: string;
  name: string;
}
export interface Binding {
  userId: number;
  username: string;
  nickname: string;
  phone: string;
  status: number;
  lastLoginTime?: string;
  party: string;
  account: string;
}
export interface UnboundParty {
  code: string;
  name: string;
  ticketCount: number;
  lastDay: string;
}
export interface StartInfo {
  day: string;
  startedAt?: string;
  startedBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  maxDay?: string;
  openingCount: number;
  openingKg: number;
}
export interface Price {
  party: string;
  day: string;
  cents: number;
}
export interface PriceRecord {
  id: number;
  party: string;
  day: string;
  cents: number;
  createdAt: string;
  createdBy: string;
}
export interface Ticket {
  id: number;
  site: string;
  number: string;
  plate: string;
  party: string;
  name: string;
  day: string;
  kg: number;
  cents: number;
  amount: number;
  state: string;
  paymentState?: string;
  booked?: boolean;
  overdue: boolean;
  paymentId: number;
}
export interface ProofMeta {
  id: number;
  sortOrder: number;
}
export interface Transfer {
  id: number;
  paymentId: number;
  amount: number;
  serial: string;
  received: string;
  proof?: string;
}
export type PaymentState = 'submitted' | 'confirmed' | 'paid' | 'returned' | 'withdrawn';
export interface Payment {
  id: number;
  party: string;
  name: string;
  state: PaymentState | string;
  reason: string;
  remark?: string;
  submittedByName?: string;
  confirmedByName?: string;
  confirmedAt?: string;
  createdAt: string;
  account?: string;
  changed: boolean;
  lines: Ticket[];
  proofs?: ProofMeta[];
  transfers: Transfer[];
}
export interface PaymentEvent {
  action: string;
  actorName: string;
  reason?: string;
  createdAt: string;
}
export interface Summary {
  party: string;
  name: string;
  count: number;
  kg: number;
  unpriced: number;
  openKg: number;
  open: number;
  pendingKg: number;
  pending: number;
  paidKg: number;
  paid: number;
  overdueKg: number;
  overdue: number;
  received: number;
}
export interface Ledger {
  access: Access;
  start: string;
  startInfo?: StartInfo;
  days: number;
  unmergedTickets?: number;
  unpricedCount?: number;
  todoPaymentsCount?: number;
  parties: Party[];
  bindings: Binding[];
  unboundActiveParties?: UnboundParty[];
  accounts?: string[];
  prices: Price[];
  priceHistory?: PriceRecord[];
  tickets: Ticket[];
  payments: Payment[];
  summary: Summary[];
  total: Summary;
}
export interface ReceiptItem {
  transferId: number;
  paymentId: number;
  party: string;
  name: string;
  account: string;
  serial: string;
  received: string;
  amount: number;
  ticketCount: number;
  totalKg: number;
  confirmedBy?: string;
  confirmedAt?: string;
}
export interface AccountReceiptSummary {
  account: string;
  count: number;
  totalAmount: number;
}
export interface ReceiptsResponse {
  items: ReceiptItem[];
  byAccount: AccountReceiptSummary[];
  accounts: string[];
  totalCount: number;
  totalAmount: number;
}
export interface CreateCustomerAccountInput {
  username: string;
  nickname: string;
  phone?: string;
  password: string;
  party: string;
  account: string;
}
export interface CreateCustomerAccountResult {
  userId: number;
  username: string;
  nickname: string;
  phone: string;
  party: string;
  account: string;
}
