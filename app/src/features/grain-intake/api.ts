import { generateIdempotencyKey, get, getPage, post, put, type PaginatedResult } from '@/services/api';
import type {
  GrainCommandPayload,
  GrainPermit,
  GrainTrip,
  GrainTripDetail,
  GrainTripInput,
  GrainTripsQuery,
  DeductionEvaluation,
  GranaryOption,
  LabInspection,
  TicketCandidate,
} from './types';

export function fetchGrainTrips(
  params: GrainTripsQuery = {},
): Promise<PaginatedResult<GrainTrip>> {
  return getPage<GrainTrip>('/grain-intake/trips', {
    ...(params.queue ? {queue:params.queue}:{}),
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20,
    ...(params.keyword?.trim() ? { keyword: params.keyword.trim() } : {}),
    ...(params.stage ? { stage: params.stage } : {}),
    ...(params.siteCode ? { siteCode: params.siteCode } : {}),
    ...(params.method ? { method: params.method } : {}),
    ...(params.order ? { order: params.order } : {}),
  });
}

export function fetchGrainTripDetail(id: number): Promise<GrainTripDetail> {
  return get<GrainTripDetail>(`/grain-intake/trips/${id}`);
}

/** 化验录入时按物料和水分预览云端水分扣减规则。 */
export function fetchDeductionPreview(
  materialCode: string,
  moisture: string,
): Promise<DeductionEvaluation[]> {
  return get<DeductionEvaluation[]>('/grain-intake/deduction-preview', {
    materialCode,
    moisture,
  });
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

export function fetchTripDefaults(): Promise<{ siteCode: string }> {
  return get<{ siteCode: string }>('/grain-intake/trip-defaults');
}

export function saveGrainTrip(
  input: GrainTripInput,
  original?: { id: number; version: number },
): Promise<GrainTripDetail> {
  if (original) {
    return put<GrainTripDetail>(`/grain-intake/trips/${original.id}`, {
      ...input,
      version: original.version,
    });
  }
  return post<GrainTripDetail>('/grain-intake/trips', input, {
    headers: { 'Idempotency-Key': generateIdempotencyKey() },
  });
}

export function fetchGranaries(): Promise<GranaryOption[]> {
  return get<GranaryOption[]>('/granaries', { enabled: true });
}

export function fetchTicketCandidates(tripId: number): Promise<TicketCandidate[]> {
  return get<TicketCandidate[]>(`/grain-intake/trips/${tripId}/ticket-candidates`);
}

export function fetchUnlinkedInspections(params: {
  siteCode?: string;
  plate?: string;
  keyword?: string;
}): Promise<PaginatedResult<LabInspection>> {
  return getPage<LabInspection>('/laboratory/inspections', {
    unlinked: true,
    page: 1,
    pageSize: 20,
    ...(params.siteCode ? { siteCode: params.siteCode } : {}),
    ...(params.plate ? { plate: params.plate } : {}),
    ...(params.keyword?.trim() ? { keyword: params.keyword.trim() } : {}),
  });
}

export function createInspection(input: {
  tripId?: number | null;
  siteCode?: string;
  plate?: string;
  materialCode?: string;
  partyCode?: string;
  moisture: string;
  bulkDensity: string;
  conclusion: 'accept' | 'reject';
  reason?: string;
  remark?: string;
}): Promise<LabInspection> {
  return post<LabInspection>('/laboratory/inspections', input, {
    headers: { 'Idempotency-Key': generateIdempotencyKey() },
  });
}

export function voidInspection(id: number, version: number, reason: string): Promise<LabInspection> {
  return post<LabInspection>(
    `/laboratory/inspections/${id}/void`,
    { version, reason },
    { headers: { 'Idempotency-Key': generateIdempotencyKey() } },
  );
}

export type GrainTripActionName =
  | 'record-visual'
  | 'link-inspection'
  | 'unlink-inspection'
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

export function runGrainTripAction(
  tripId: number,
  action: GrainTripActionName,
  payload: GrainCommandPayload,
): Promise<GrainTripDetail> {
  return post<GrainTripDetail>(`/grain-intake/trips/${tripId}/${action}`, payload, {
    headers: { 'Idempotency-Key': generateIdempotencyKey() },
  });
}

export type GrainTone = 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const STAGE_LABEL_MAP: Record<string, string> = {
  in_progress: '进行中',
  ready_to_exit: '待放行',
  cancelled: '已作废',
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

const DECIMAL_PATTERN = /^(0|[1-9][0-9]{0,5})(\.[0-9]{1,2})?$/;

export function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const dot = cleaned.indexOf('.');
  if (dot === -1) return cleaned;
  const head = cleaned.slice(0, dot + 1);
  const tail = cleaned.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  return `${head}${tail}`;
}

export function validateLabMetrics(moisture: string, bulkDensity: string): {
  moistureError?: string;
  bulkDensityError?: string;
  valid: boolean;
} {
  const m = moisture.trim();
  const b = bulkDensity.trim();
  let moistureError: string | undefined;
  let bulkDensityError: string | undefined;
  if (m) {
    if (!DECIMAL_PATTERN.test(m) || Number(m) > 100) {
      moistureError = '水分须为 0 至 100 之间的数字（最多 2 位小数）';
    }
  }
  if (b) {
    if (!DECIMAL_PATTERN.test(b) || Number(b) <= 0) {
      bulkDensityError = '容量须为大于 0 的数字（最多 2 位小数）';
    }
  }
  return {
    moistureError,
    bulkDensityError,
    valid: Boolean(m && b && !moistureError && !bulkDensityError),
  };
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
