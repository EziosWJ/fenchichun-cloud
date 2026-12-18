export interface Access {
  customer: boolean;
  view?: boolean;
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
  party: string;
  account: string;
}
export interface Price {
  party: string;
  day: string;
  cents: number;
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
export interface Payment {
  id: number;
  party: string;
  name: string;
  state: string;
  reason: string;
  remark: string;
  createdAt: string;
  account?: string;
  submittedByName?: string;
  confirmedByName?: string;
  confirmedAt?: string;
  changed: boolean;
  lines: Ticket[];
  proofs: ProofMeta[];
  transfers: Transfer[];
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
  days: number;
  parties: Party[];
  bindings: Binding[];
  prices: Price[];
  tickets: Ticket[];
  payments: Payment[];
  summary: Summary[];
  total: Summary;
}
