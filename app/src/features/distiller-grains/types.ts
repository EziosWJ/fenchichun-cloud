export type DistillerGrainsMode = 'today' | 'week' | 'month' | 'detail';
export type DistillerGrainsUnit = 'day' | 'week' | 'month';

export interface DistillerGrainsDay {
  date: string;
  ticketCount: number;
  netMilliTonne: number;
}

export interface DistillerGrainsRecord {
  ticketNo: string;
  issuedAt: string;
  plate: string;
  partyCode: string;
  partyName: string;
  netMilliTonne: number;
}

export interface DistillerGrainsCustomer {
  code: string;
  name: string;
}

export interface DistillerGrainsStats {
  from: string;
  to: string;
  totalNetMilliTonne: number;
  ticketCount: number;
  days: DistillerGrainsDay[];
  records: DistillerGrainsRecord[];
  customers: DistillerGrainsCustomer[];
}

export interface DistillerGrainsQuery {
  period: 'today' | 'yesterday' | 'week' | 'last-week' | 'month' | 'last-month' | 'range';
  from?: string;
  to?: string;
  customerCode?: string;
}

export interface DistillerGrainsSummaryRow {
  key: string;
  start: string;
  end: string;
  label: string;
  meta: string;
  weight: string;
}

export interface DistillerGrainsDisplayRecord {
  ticketNo: string;
  time: string;
  plate: string;
  customer: string;
  weight: string;
}

export interface DistillerGrainsDayGroup {
  date: string;
  label: string;
  total: string;
  records: DistillerGrainsDisplayRecord[];
}
