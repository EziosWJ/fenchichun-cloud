import type { TicketResult } from '@/features/weighbridge/types';

export interface GrainTrip {
  id: number;
  number: string;
  version: number;
  siteCode: string;
  plate: string;
  materialCode: string;
  materialName: string;
  partyCode: string;
  partyName: string;
  driver: string;
  driverPhone: string;
  contractNo: string;
  remark: string;
  inspectionMethod: string;
  visualConclusion: string;
  visualReason: string;
  effectiveInspectionId?: number | null;
  unloadingLocation: string;
  unloadedAt?: string | null;
  ticketId?: number | null;
  ticketConfirmedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  exitedAt?: string | null;
  exitBasis: string;
  cancelledAt?: string | null;
  cancelledBy?: number | null;
  cancelReason?: string;
  stage: string;
  mainStage?: string;
  warnings?: string[];
  effectiveConclusion: string;
  inspectionId?: number | null;
  inspectionConclusion: string;
}

export interface GrainTripInput {
  siteCode: string;
  plate: string;
  materialCode: string;
  partyCode: string;
  driver: string;
  driverPhone: string;
  contractNo: string;
  remark: string;
  clientRequestId?: string;
  inspectionId?: number;
}

export interface LabInspection {
  id: number;
  number: string;
  version: number;
  tripId?: number | null;
  siteCode: string;
  plate: string;
  materialCode: string;
  materialName: string;
  partyCode: string;
  partyName: string;
  sampleCode?: string;
  moisture?: string;
  bulkDensity?: string;
  conclusion: string;
  reason?: string;
  remark?: string;
  status?: string;
  confirmedAt?: string;
  inspectedAt?: string;
  createdAt?: string;
}

export interface DeductionEvaluation {
  ruleId: number;
  ruleCode: string;
  ruleVersion: number;
  categoryCode: string;
  categoryName: string;
  mode: 'amount' | 'percent';
  basisField?: string;
  basisValue?: string;
  amountMilliTonne: number;
  rateBp?: number | null;
  explanation?: string;
}

export interface GranaryOption {
  id: number;
  name: string;
  enabled: boolean;
}

export interface TicketCandidate {
  siteCode: string;
  ticketNo: string;
  plate: string;
  materialCode: string;
  materialName: string;
  partyCode: string;
  partyName: string;
  finalGross: string;
  finalTare: string;
  finalNet: string;
  finalNetMilliTonne: number;
  firstConfirmedAt: string;
  secondConfirmedAt: string;
  issuedAt: string;
  linkable: boolean;
  reason: string;
  differences?: string[];
  timeWarning?: string;
}

export interface GrainPermit {
  id: number;
  number: string;
  tripId: number;
  version: number;
  status: string;
  inspectionId?: number | null;
  ticketId: number;
  createdAt: string;
  approvedAt?: string | null;
  tripNumber: string;
  plate: string;
  siteCode: string;
  exitedAt?: string | null;
  stage: string;
}

export interface GrainTripEvent {
  id: number;
  tripId: number;
  action: string;
  description: string;
  actorId?: number | null;
  actorName: string;
  createdAt: string;
}

export interface GrainTripDetail {
  trip: GrainTrip;
  inspections: LabInspection[];
  permit?: GrainPermit | null;
  ticket?: TicketResult | null;
  events: GrainTripEvent[];
  deductions?: DeductionEvaluation[];
  ticketWarning: string;
}

export interface GrainTripsQuery {
  queue?:string;
  page?: number;
  pageSize?: number;
  keyword?: string;
  stage?: string;
  siteCode?: string;
  method?: 'lab' | 'visual';
  order?: string;
}

export interface GrainCommandPayload {
  version: number;
  location?: string;
  basis?: 'permit' | 'rejection';
  permitId?: number;
  inspectionId?: number;
  inspectionVersion?: number;
  conclusion?: string;
  reason?: string;
  ticketSiteCode?: string;
  ticketNo?: string;
  syncFromTicket?: boolean;
  autoApprove?: boolean;
}
