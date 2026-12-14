import type {
  CurrentResponse,
  Customer,
  PlateCandidates,
  PrintCommand,
  PrintContext,
  PrintStatus,
  ScaleReading,
  WebHistoryItem,
  WebSession,
  Weighing,
} from './types';

export const API_PREFIX = '/api/v1';
const SESSION_KEY = 'fcc.outbound.web.session.v1';
const ENTRY_KEY_STORAGE = 'fcc.outbound.web.entry-key.v1';

export class ApiError extends Error {
  status: number;
  code?: number;
  unauthorized: boolean;

  constructor(message: string, status: number, code?: number, unauthorized = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.unauthorized = unauthorized;
  }
}

interface Envelope<T> {
  code: number;
  message: string;
  data: T;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, { ...init, headers });
  } catch {
    throw new ApiError('网络连接失败，请检查网络后重试', 0, undefined, false);
  }
  let body: Envelope<T> | null = null;
  try {
    body = (await response.json()) as Envelope<T>;
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message = body?.message || `请求失败（${response.status}）`;
    throw new ApiError(message, response.status, body?.code, response.status === 401);
  }
  if (!body || typeof body.code !== 'number') {
    throw new ApiError('服务响应格式异常', response.status);
  }
  if (body.code !== 200) {
    throw new ApiError(body.message || '请求失败', response.status, body.code);
  }
  return body.data;
}

export function resolveEntryKey(): string {
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('key');
  const fromQuery = new URLSearchParams(window.location.search).get('key');
  const fromEnv = (import.meta.env.VITE_WEB_ENTRY_KEY as string | undefined) ?? '';
  if (fromHash || fromQuery || fromEnv) {
    return (fromHash || fromQuery || fromEnv).trim();
  }
  try {
    const stored = window.localStorage.getItem(ENTRY_KEY_STORAGE);
    if (stored) return stored;
  } catch {
    // ignore
  }
  return import.meta.env.DEV ? 'fc-web-local-entry' : '';
}

export function loadStoredSession(): WebSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WebSession;
    if (!parsed.token || !parsed.expiresAt) return null;
    if (new Date(parsed.expiresAt).getTime() <= Date.now() + 30_000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: WebSession): void {
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // storage may be disabled; the in-memory session still works for this visit
  }
}

export function clearStoredSession(): void {
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

export async function bootstrapSession(entryKey: string): Promise<WebSession> {
  const data = await request<WebSession>('/grain-outbound/web/sessions', {
    method: 'POST',
    body: JSON.stringify({ entryKey }),
  });
  saveStoredSession(data);
  try {
    window.localStorage.setItem(ENTRY_KEY_STORAGE, entryKey);
  } catch {
    // ignore
  }
  return data;
}

export function getCustomers(token: string): Promise<{ items: Customer[] }> {
  return request('/grain-outbound/web/customers', {}, token);
}

export function getWeight(token: string): Promise<ScaleReading> {
  return request('/grain-outbound/web/weight', {}, token);
}

export function getPlateCandidates(token: string): Promise<PlateCandidates> {
  return request('/grain-outbound/web/plate-candidates', {}, token);
}

export function getCurrent(token: string, plate: string): Promise<CurrentResponse> {
  return request(
    `/grain-outbound/web/current?plate=${encodeURIComponent(plate)}`,
    {},
    token,
  );
}

export function getWeighing(token: string, id: number): Promise<CurrentResponse> {
  return request(`/grain-outbound/web/weighings/${id}`, {}, token);
}

export function createFirstQR(
  token: string,
  plate: string,
  partyCode: string,
): Promise<Weighing> {
  return request(
    '/grain-outbound/web/weighings/first-qr',
    { method: 'POST', body: JSON.stringify({ plate, partyCode }) },
    token,
  );
}

export function createSecondQR(token: string, plate: string): Promise<Weighing> {
  return request(
    '/grain-outbound/web/weighings/second-qr',
    { method: 'POST', body: JSON.stringify({ plate }) },
    token,
  );
}

export function cancelPending(token: string, plate: string): Promise<null> {
  return request(
    `/grain-outbound/web/weighings/pending?plate=${encodeURIComponent(plate)}`,
    { method: 'DELETE' },
    token,
  );
}

export function getPrintStatus(
  token: string,
  id: number,
  context: PrintContext = 'completion',
): Promise<PrintStatus> {
  return request(
    `/grain-outbound/web/weighings/${id}/print-status?context=${context}`,
    {},
    token,
  );
}

export function getWebHistory(
  token: string,
  params: { days: number; plate?: string; partyCode?: string },
): Promise<{ items: WebHistoryItem[]; maxReprints: number }> {
  const query = new URLSearchParams();
  query.set('days', String(params.days));
  if (params.plate) query.set('plate', params.plate);
  if (params.partyCode) query.set('partyCode', params.partyCode);
  return request(`/grain-outbound/web/history?${query.toString()}`, {}, token);
}

export function startHistoryReprint(token: string, id: number): Promise<PrintCommand> {
  return request(
    `/grain-outbound/web/history/${id}/reprint`,
    { method: 'POST', body: '{}' },
    token,
  );
}

export function startPrint(token: string, id: number): Promise<PrintCommand> {
  return request(
    `/grain-outbound/web/weighings/${id}/print`,
    { method: 'POST', body: '{}' },
    token,
  );
}

export function createPrintScan(
  token: string,
  id: number,
  reason: string,
  context: PrintContext = 'completion',
): Promise<{ value: string; expiresAt: string }> {
  return request(
    `/grain-outbound/web/weighings/${id}/print-scan?context=${context}`,
    { method: 'POST', body: JSON.stringify({ reason }) },
    token,
  );
}

export function verifyPrint(
  token: string,
  id: number,
  result: 'printed' | 'not_printed',
  context: PrintContext = 'completion',
): Promise<PrintCommand> {
  return request(
    `/grain-outbound/web/weighings/${id}/print-verify?context=${context}`,
    { method: 'POST', body: JSON.stringify({ result }) },
    token,
  );
}

export function qrImageUrl(value: string): string {
  return `${API_PREFIX}/grain-outbound/handoffs/qr?value=${encodeURIComponent(value)}`;
}
