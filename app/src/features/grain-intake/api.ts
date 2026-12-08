import { generateIdempotencyKey, get, getPage, post, type PaginatedResult } from '@/services/api';
import type {
  GrainCommandPayload,
  GrainPermit,
  GrainTrip,
  GrainTripDetail,
  GrainTripsQuery,
} from './types';

export function fetchGrainTrips(
  params: GrainTripsQuery = {},
): Promise<PaginatedResult<GrainTrip>> {
  return getPage<GrainTrip>('/grain-intake/trips', {
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20,
    ...(params.keyword?.trim() ? { keyword: params.keyword.trim() } : {}),
    ...(params.stage ? { stage: params.stage } : {}),
    ...(params.siteCode ? { siteCode: params.siteCode } : {}),
  });
}

export function fetchGrainTripDetail(id: number): Promise<GrainTripDetail> {
  return get<GrainTripDetail>(`/grain-intake/trips/${id}`);
}

export function fetchGrainPermits(
  params: GrainTripsQuery = {},
): Promise<PaginatedResult<GrainPermit>> {
  return getPage<GrainPermit>('/grain-intake/permits', {
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20,
    ...(params.keyword?.trim() ? { keyword: params.keyword.trim() } : {}),
    ...(params.stage ? { stage: params.stage } : {}),
    ...(params.siteCode ? { siteCode: params.siteCode } : {}),
  });
}

export function fetchGrainRejections(
  params: GrainTripsQuery = {},
): Promise<PaginatedResult<GrainTrip>> {
  return getPage<GrainTrip>('/grain-intake/rejections', {
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20,
    ...(params.keyword?.trim() ? { keyword: params.keyword.trim() } : {}),
    ...(params.stage ? { stage: params.stage } : {}),
    ...(params.siteCode ? { siteCode: params.siteCode } : {}),
  });
}

export function fetchExitBasis(tripId: number): Promise<GrainTripDetail> {
  return get<GrainTripDetail>(`/grain-intake/exit-basis/${tripId}`);
}

export function runGrainTripAction(
  tripId: number,
  action: 'confirm-unloading' | 'issue-permit' | 'approve-permit' | 'confirm-exit',
  payload: GrainCommandPayload,
): Promise<GrainTripDetail> {
  return post<GrainTripDetail>(`/grain-intake/trips/${tripId}/${action}`, payload, {
    headers: { 'Idempotency-Key': generateIdempotencyKey() },
  });
}

export type GrainTone = 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const STAGE_LABEL_MAP: Record<string, string> = {
  pending_inspection: '待检验',
  pending_unload: '待卸货',
  pending_ticket: '待磅单',
  accepted: '接收待完成',
  rejected: '拒收待出厂',
  ready: '待开证',
  permit_pending: '待审批',
  permit_approved: '待放行',
  exited: '已出厂',
  blocked: '需核查',
};

export function formatGrainStageLabel(stage: string, inspectionMethod?: string): string {
  if (!stage) return '流转中';
  if (stage === 'pending_inspection' && inspectionMethod) {
    return inspectionMethod === 'visual' ? '待目测' : '待化验';
  }
  return STAGE_LABEL_MAP[stage] ?? stage;
}

export function getGrainStageTone(stage: string, exitedAt?: string | null): GrainTone {
  if (exitedAt || stage === 'exited' || stage.includes('已出厂') || stage.includes('退厂')) {
    return stage === 'rejected' || stage.includes('拒收') ? 'danger' : 'success';
  }
  if (stage === 'rejected' || stage === 'blocked' || stage.includes('拒收') || stage.includes('核查')) {
    return 'danger';
  }
  if (
    stage === 'permit_pending' ||
    stage === 'permit_approved' ||
    stage === 'ready' ||
    stage.includes('待放行') ||
    stage.includes('待出厂') ||
    stage.includes('待审批')
  ) {
    return 'info';
  }
  if (stage.startsWith('pending_') || stage === 'accepted' || stage.includes('待')) {
    return 'warning';
  }
  return 'brand';
}
