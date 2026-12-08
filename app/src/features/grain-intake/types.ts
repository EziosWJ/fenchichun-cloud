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
  stage: string;
  effectiveConclusion: string;
  inspectionId?: number | null;
  inspectionConclusion: string;
}

export interface LabInspection {
  id: number;
  version: number;
  sampleCode?: string;
  moisture?: string;
  bulkDensity?: string;
  conclusion: string;
  reason?: string;
  status?: string;
  inspectedAt?: string;
  createdAt?: string;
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
  ticketWarning: string;
}

export interface GrainTripsQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  stage?: string;
  siteCode?: string;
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
}
