import { get, getPage, post, put } from '../../lib/api/client';
import type { Inspection } from '../laboratory/api';
import type { TicketRecord } from '../weighbridge/api';
import type { DeductionEvaluation } from '../deduction/api';
export interface TripInput {
  siteCode: string; plate: string; materialCode: string; partyCode: string;
  driver: string; driverPhone: string; contractNo: string; remark: string;
  clientRequestId?: string;
  inspectionId?: number | null;
}
export interface Trip extends TripInput {
  id: number; number: string; version: number; materialName: string; partyName: string;
  inspectionMethod: 'lab' | 'visual'; visualConclusion: '' | 'accept' | 'reject'; visualReason: string; visualInspectedAt: string | null; visualInspectedBy: number | null;
  effectiveInspectionId: number | null; effectiveSelectedAt: string | null; effectiveSelectedBy: number | null;
  unloadingLocation: string; unloadedAt: string | null; unloadedBy: number | null;
  ticketId: number | null; ticketConfirmedAt?: string | null; ticketConfirmedBy?: number | null; createdBy: number; createdAt: string; updatedAt: string;
  exitedAt: string | null; exitedBy: number | null; exitBasis: string; exitInspectionId: number | null;
  cancelledAt?: string | null; cancelledBy?: number | null; cancelReason?: string;
  stage: string; mainStage?: 'in_progress' | 'ready_to_exit' | 'exited' | 'cancelled' | string;
  warnings?: string[];
  effectiveConclusion: string;
  inspectionId: number | null; inspectionConclusion: string;
}
export interface Permit {
  id: number; number: string; tripId: number; version: number; status: 'pending' | 'approved' | 'revoked';
  inspectionId: number | null; ticketId: number; createdBy: number; createdAt: string;
  approvedBy: number | null; approvedAt: string | null;
  revokedBy?: number | null; revokedAt?: string | null; revokeReason?: string;
  tripNumber: string; plate: string; siteCode: string; exitedAt: string | null; stage: string;
}
export interface TripEvent { id: number; tripId: number; action: string; description: string; actorId: number | null; actorName: string; createdAt: string }
export interface TripDetail { trip: Trip; inspections: Inspection[]; permit: Permit | null; ticket: TicketRecord | null; events: TripEvent[]; deductions: DeductionEvaluation[]; ticketWarning?: string }
export interface TicketCandidate {
  siteCode: string; ticketNo: string; plate: string; materialCode: string; materialName: string;
  partyCode: string; partyName: string; finalGross: string; finalTare: string; finalNet: string; finalNetMilliTonne: number;
  firstConfirmedAt: string; secondConfirmedAt: string; issuedAt: string; linkable: boolean; reason: string;
  differences?: string[]; timeWarning?: string;
}
export type TripAction =
  | 'record-visual'
  | 'link-inspection'
  | 'unlink-inspection'
  | 'select-inspection'
  | 'confirm-unloading'
  | 'revoke-unloading'
  | 'link-ticket'
  | 'unlink-ticket'
  | 'confirm-ticket'
  | 'issue-permit'
  | 'approve-permit'
  | 'revoke-permit'
  | 'cancel'
  | 'confirm-exit';
export interface TripCommand {
  inspectionId?: number; inspectionVersion?: number; location?: string; conclusion?: 'accept' | 'reject'; reason?: string;
  ticketSiteCode?: string; ticketNo?: string; basis?: 'permit' | 'rejection'; permitId?: number;
  syncFromTicket?: boolean; autoApprove?: boolean;
}
const base = '/grain-intake';
export const trips = (params: Record<string, unknown>) => getPage<Trip>(`${base}/trips`, params);
export const permits = (params: Record<string, unknown>) => getPage<Permit>(`${base}/permits`, params);
export const rejections = (params: Record<string, unknown>) => getPage<Trip>(`${base}/rejections`, params);
export const tripDetail = (id: number, gate = false) => get<TripDetail>(`${base}/${gate ? 'exit-basis' : 'trips'}/${id}`);
export const saveTrip = (input: TripInput, original?: Trip) => original
  ? put<TripDetail>(`${base}/trips/${original.id}`, { ...input, version: original.version })
  : post<TripDetail>(`${base}/trips`, input);
export const ticketCandidates = (id: number) => get<TicketCandidate[]>(`${base}/trips/${id}/ticket-candidates`);
export const tripDefaults = () => get<{ siteCode: string }>(`${base}/trip-defaults`);
export const tripAction = (trip: Trip, action: TripAction, input: TripCommand = {}) => post<TripDetail>(`${base}/trips/${trip.id}/${action}`, { ...input, version: trip.version });
export const tripStages = [
  { value: 'in_progress', label: '进行中' },
  { value: 'ready_to_exit', label: '待放行' },
  { value: 'pending_inspection', label: '待检验' },
  { value: 'pending_unload', label: '待卸货' },
  { value: 'pending_ticket', label: '待磅单' },
  { value: 'ready', label: '待开证' },
  { value: 'rejected', label: '拒收待出厂' },
  { value: 'permit_approved', label: '已开证待放行' },
  { value: 'exited', label: '已出厂' },
  { value: 'cancelled', label: '已作废' },
  { value: 'all', label: '全部含作废' },
];
export const mainStageLabel = (mainStage?: string, fallbackStage?: string) => {
  switch (mainStage) {
    case 'in_progress': return '进行中';
    case 'ready_to_exit': return '待放行';
    case 'exited': return '已出厂';
    case 'cancelled': return '已作废';
    default: return stageLabel(fallbackStage ?? '');
  }
};
export const stageLabel = (stage: string, inspectionMethod?: string) => {
  if (stage === 'pending_inspection' && inspectionMethod) return inspectionMethod === 'visual' ? '待目测' : '待化验';
  return tripStages.find((v) => v.value === stage)?.label ?? stage;
};
