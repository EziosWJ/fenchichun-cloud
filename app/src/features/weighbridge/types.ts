import type { PaginatedResult } from '@/services/api';

export interface NetAdjustmentItem {
  categoryCode?: string;
  categoryName?: string;
  mode?: string;
  rateBp?: number;
  amount?: string;
}

export interface TicketSnapshot {
  entryType?: string;
  firstWeighedAt?: string;
  secondWeighedAt?: string;
  ticketNo: string;
  previousTicketNo?: string | null;
  title?: string;
  plate: string;
  direction: 'inbound' | 'outbound';
  materialCode: string;
  materialName: string;
  materialSpec?: string;
  partyCode?: string;
  partyName: string;
  firstConfirmedAt: string;
  secondConfirmedAt: string;
  issuedAt: string;
  issuerName?: string;
  originalGross: string;
  originalTare: string;
  finalGross: string;
  finalTare: string;
  finalNet?: string;
  netAdjustment?: string;
  netAdjustmentMode?: string;
  netAdjustmentRateBp?: number;
  netAdjustmentCategory?: string;
  netAdjustmentCategoryName?: string;
  netAdjustments?: NetAdjustmentItem[];
  previousFinalGross?: string | null;
  previousFinalTare?: string | null;
  previousFinalNet?: string | null;
  previousNetAdjustment?: string | null;
  grossSource?: string;
  tareSource?: string;
  adjustmentRemark?: string;
  adjustedBy?: string | null;
  adjustedAt?: string | null;
  driver?: string;
  driverPhone?: string;
  contactName?: string;
  contactPhone?: string;
}

export interface TicketResult {
  siteCode: string;
  status: 'valid' | 'void';
  ticket: TicketSnapshot;
  voidReason?: string | null;
  voidedBy?: string | null;
  voidedAt?: string | null;
}

export interface TicketDirectionSummary {
  count: number;
  netMilliTonne: number;
}

export interface TicketSummary {
  validCount: number;
  voidCount: number;
  inbound: TicketDirectionSummary;
  outbound: TicketDirectionSummary;
}

export interface TicketDaySummary {
  date: string;
  validCount: number;
  voidCount: number;
  inbound: TicketDirectionSummary;
  outbound: TicketDirectionSummary;
}

export interface PaginatedTicketResult extends PaginatedResult<TicketResult> {
  summary?: TicketSummary;
  days?: TicketDaySummary[];
}

export interface WeighbridgeTicketQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  direction?: 'inbound' | 'outbound';
  status?: 'valid' | 'void';
  siteCode?: string;
  materialCode?: string;
  partyCode?: string;
  entryType?: string;
  businessDate?: boolean;
  includeDailySummary?: boolean;
  from?: string;
  to?: string;
}

export interface WeighbridgeFilterValues {
  direction?: 'inbound' | 'outbound';
  status?: 'valid' | 'void';
  entryType?: 'manual_supplement';
  siteCode?: string;
  materialCode?: string;
  partyCode?: string;
}

export function countActiveFilters(values: WeighbridgeFilterValues): number {
  return (
    (values.direction ? 1 : 0) +
    (values.status ? 1 : 0) +
    (values.entryType ? 1 : 0) +
    (values.siteCode ? 1 : 0) +
    (values.materialCode ? 1 : 0) +
    (values.partyCode ? 1 : 0)
  );
}

export interface WeighbridgeSite {
  code: string;
  name: string;
  enabled: boolean;
}

export interface WeighbridgeMaterial {
  code: string;
  name: string;
  spec?: string;
  inspectionMethod?: 'lab' | 'visual' | string;
  enabled: boolean;
}

export interface WeighbridgeParty {
  code: string;
  name: string;
  shortName?: string;
  isSupplier?: boolean;
  enabled: boolean;
}

export interface DirectionTotal {
  direction: 'inbound' | 'outbound' | string;
  materialCode: string;
  partyCode: string;
  count: number;
  netMilliTonne: number;
}
