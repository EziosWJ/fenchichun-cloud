import { buildApiPrefixUrl } from '@/config/env';
import { del, get, getApiBaseUrl, post } from '@/services/api';
import type {
  CurrentResponse,
  HistoryPage,
  HistoryQuery,
  OutboundPrintCommand,
  OutboundPrintScanResult,
  OutboundPrintStatus,
  OutboundProfile,
  OutboundWeighing,
  PlateCandidatesResponse,
  ScaleReading,
} from './types';

export function buildHandoffQrImageUrl(value: string): string {
  const prefix = buildApiPrefixUrl(getApiBaseUrl());
  return `${prefix}/grain-outbound/handoffs/qr?value=${encodeURIComponent(value)}`;
}

export function fetchOutboundProfile(): Promise<OutboundProfile> {
  return get<OutboundProfile>('/grain-outbound/me');
}

export function fetchOutboundCurrent(): Promise<CurrentResponse> {
  return get<CurrentResponse>('/grain-outbound/current');
}

export function fetchOutboundWeight(): Promise<ScaleReading> {
  return get<ScaleReading>('/grain-outbound/weight');
}

export function fetchOutboundPlateCandidates(): Promise<PlateCandidatesResponse> {
  return get<PlateCandidatesResponse>('/grain-outbound/plate-candidates');
}

export function createFirstWeighQR(plate?: string): Promise<OutboundWeighing> {
  const payload = plate ? { plate } : {};
  return post<OutboundWeighing>('/grain-outbound/weighings/first-qr', payload, {
    idempotencyKey: true,
  });
}

export function createSecondWeighQR(): Promise<OutboundWeighing> {
  return post<OutboundWeighing>('/grain-outbound/weighings/second-qr', {}, {
    idempotencyKey: true,
  });
}

export function cancelPendingWeighing(): Promise<null> {
  return del<null>('/grain-outbound/weighings/pending');
}

export function fetchOutboundHistory(query: HistoryQuery = {}): Promise<HistoryPage> {
  const params: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') {
      params[key] = value;
    }
  }
  return get<HistoryPage>('/grain-outbound/weighings', params);
}

export function fetchOutboundPrintStatus(
  weighingId: number,
  context: 'completion' | 'history',
): Promise<OutboundPrintStatus> {
  return get<OutboundPrintStatus>(`/grain-outbound/weighings/${weighingId}/print-status`, {
    context,
  });
}

export function startOutboundPrint(weighingId: number): Promise<OutboundPrintCommand> {
  return post<OutboundPrintCommand>(
    `/grain-outbound/weighings/${weighingId}/print`,
    {},
    { idempotencyKey: true },
  );
}

export function createOutboundPrintScan(
  weighingId: number,
  reason: string,
): Promise<OutboundPrintScanResult> {
  return post<OutboundPrintScanResult>(
    `/grain-outbound/weighings/${weighingId}/print-scan`,
    { reason },
    { idempotencyKey: true },
  );
}

export function verifyOutboundPrint(
  weighingId: number,
  result: 'printed' | 'not_printed',
): Promise<OutboundPrintCommand> {
  return post<OutboundPrintCommand>(
    `/grain-outbound/weighings/${weighingId}/print-verify`,
    { result },
    { idempotencyKey: true },
  );
}
