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
  from?: string;
  to?: string;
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
