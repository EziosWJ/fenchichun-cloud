import { AxiosHeaders, create as createAxios, type AxiosRequestConfig, type AxiosResponse } from 'axios';
import { buildApiPrefixUrl, env } from '@/config/env';
import { logger } from '@/services/logger';
import { ApiError, classifyApiCode, normalizeApiError } from './errors';
import type { ApiEnvelope, ApiErrorBody, BackendPage, PaginatedResult } from './types';

export interface AuthTokenSnapshot {
  tokenName: string;
  tokenValue: string;
  sessionVersion: number;
}

export interface ApiRequestConfig extends AxiosRequestConfig {
  /**
   * 关键写操作幂等键：
   * - 传 `true` 时由客户端自动生成 UUID v4 并写入 `Idempotency-Key`
   * - 传字符串时直接复用该键（适用于弱网重试或离线队列补发）
   */
  idempotencyKey?: string | true;
  /** 为 true 时不自动附加认证头，且 401 不触发全局失效处理。 */
  skipAuth?: boolean;
  /** 为 true 时不绑定全局会话取消信号（用于退出登录后台吊销等）。 */
  skipScopeAbort?: boolean;
}

type TokenProvider = () => AuthTokenSnapshot | null;
type UnauthorizedHandler = (requestSessionVersion: number) => void;

let tokenProvider: TokenProvider | null = null;
let unauthorizedHandler: UnauthorizedHandler | null = null;
let handlingUnauthorized = false;
let scopeController = new AbortController();
export function cancelSessionRequests() {
  scopeController.abort();
  scopeController = new AbortController();
}

let currentBaseUrl = env.defaultApiBaseUrl;

export const apiClient = createAxios({
  baseURL: buildApiPrefixUrl(currentBaseUrl),
  timeout: 10_000,
  headers: { Accept: 'application/json' },
});

export function setApiBaseUrl(baseUrl: string): void {
  currentBaseUrl = baseUrl;
  apiClient.defaults.baseURL = buildApiPrefixUrl(baseUrl);
}

export function getApiBaseUrl(): string {
  return currentBaseUrl;
}

export function setAuthTokenProvider(provider: TokenProvider | null): void {
  tokenProvider = provider;
}

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

function generateRequestId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `fcc-${Date.now().toString(36)}-${rand}`;
}

export function generateIdempotencyKey(): string {
  // 部分原生运行时未提供 Web Crypto，幂等键仍可在本地生成。
  const bytes =
    typeof globalThis.crypto?.getRandomValues === 'function'
      ? globalThis.crypto.getRandomValues(new Uint8Array(16))
      : Uint8Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  const view = new DataView(bytes.buffer);
  view.setUint8(6, (view.getUint8(6) & 0x0f) | 0x40);
  view.setUint8(8, (view.getUint8(8) & 0x3f) | 0x80);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function notifyUnauthorized(requestSessionVersion: number): void {
  if (handlingUnauthorized) return;
  handlingUnauthorized = true;
  try {
    unauthorizedHandler?.(requestSessionVersion);
  } finally {
    handlingUnauthorized = false;
  }
}

/** 后端 Go API 成功业务码为 200；兼容 HTTP 200 + 业务码失败。 */
function unwrap<T>(response: AxiosResponse<ApiEnvelope<T>>, requestId: string): T {
  const body = response.data;
  if (!body || typeof body !== 'object' || typeof body.code !== 'number') {
    return body as unknown as T;
  }
  if (body.code !== 200) {
    const kind = classifyApiCode(body.code, response.status);
    const errorBody = body as unknown as ApiErrorBody;
    throw new ApiError(kind, body.message || '请求失败', {
      status: response.status,
      code: body.code,
      data: body.data,
      details: errorBody.details,
      requestId,
      response,
    });
  }
  return body.data;
}

interface SubscribableAbortSignal {
  aborted: boolean;
  addEventListener?: (type: 'abort', listener: () => void, options?: { once?: boolean }) => void;
  removeEventListener?: (type: 'abort', listener: () => void) => void;
}

export async function request<T>(config: ApiRequestConfig): Promise<T> {
  const { idempotencyKey, skipAuth, skipScopeAbort, ...axiosConfig } = config;
  const requestId = generateRequestId();
  const snapshot = skipAuth ? null : (tokenProvider?.() ?? null);
  const headers = AxiosHeaders.from(
    axiosConfig.headers as AxiosHeaders | Record<string, string> | undefined,
  );
  headers.set('X-Request-ID', requestId);

  if (idempotencyKey === true) {
    headers.set('Idempotency-Key', generateIdempotencyKey());
  } else if (typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
    headers.set('Idempotency-Key', idempotencyKey.trim());
  }

  if (snapshot?.tokenValue) {
    const headerName = snapshot.tokenName || 'Authorization';
    const value = /^Bearer\s/i.test(snapshot.tokenValue)
      ? snapshot.tokenValue
      : `Bearer ${snapshot.tokenValue}`;
    headers.set(headerName, value);
  }

  const requestController = new AbortController();
  const cleanups: (() => void)[] = [];
  const bindAbort = (signal?: SubscribableAbortSignal) => {
    if (!signal) return;
    if (signal.aborted) {
      requestController.abort();
      return;
    }
    if (typeof signal.addEventListener !== 'function') return;
    const onAbort = () => requestController.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    if (typeof signal.removeEventListener === 'function') {
      cleanups.push(() => signal.removeEventListener?.('abort', onAbort));
    }
  };

  if (!skipScopeAbort) {
    bindAbort(scopeController.signal);
  }
  bindAbort(axiosConfig.signal as SubscribableAbortSignal | undefined);

  const configuredTimeout =
    typeof axiosConfig.timeout === 'number' ? axiosConfig.timeout : apiClient.defaults.timeout;
  const timeoutMs =
    typeof configuredTimeout === 'number' && Number.isFinite(configuredTimeout)
      ? configuredTimeout
      : 10_000;

  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    if (requestController.signal.aborted) {
      throw new ApiError('canceled', '会话已切换', { requestId });
    }

    const httpPromise = apiClient.request<ApiEnvelope<T>>({
      ...axiosConfig,
      signal: requestController.signal,
      headers,
    });

    const response =
      timeoutMs > 0
        ? await new Promise<AxiosResponse<ApiEnvelope<T>>>((resolve, reject) => {
            timer = setTimeout(() => {
              timedOut = true;
              requestController.abort();
              reject(new ApiError('timeout', '请求超时，请稍后重试', { requestId }));
            }, timeoutMs);
            httpPromise.then(resolve, reject);
          })
        : await httpPromise;

    if (requestController.signal.aborted) {
      throw timedOut
        ? new ApiError('timeout', '请求超时，请稍后重试', { requestId })
        : new ApiError('canceled', '会话已切换', { requestId });
    }
    return unwrap(response, requestId);
  } catch (error) {
    const normalized = timedOut
      ? new ApiError('timeout', '请求超时，请稍后重试', { requestId, original: error })
      : normalizeApiError(error, requestId);
    logger.warn('api.client', `${axiosConfig.method ?? 'GET'} ${axiosConfig.url ?? ''} failed`, {
      requestId,
      errorCode: normalized.code ?? normalized.status,
      context: { kind: normalized.kind, message: normalized.message },
    });
    if (normalized.kind === 'unauthorized' && snapshot && !skipAuth) {
      notifyUnauthorized(snapshot.sessionVersion);
    }
    throw normalized;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    for (const cleanup of cleanups) {
      cleanup();
    }
  }
}

export function toPaginated<T>(page: BackendPage<T>): PaginatedResult<T> {
  return {
    items: Array.isArray(page.records) ? page.records : [],
    total: page.total ?? 0,
    page: page.page ?? 1,
    pageSize: page.pageSize ?? 10,
  };
}

export async function get<T>(
  url: string,
  params?: Record<string, unknown>,
  config?: ApiRequestConfig,
): Promise<T> {
  return request<T>({ ...config, url, method: 'GET', params });
}

export async function getPage<T>(
  url: string,
  params?: Record<string, unknown>,
  config?: ApiRequestConfig,
): Promise<PaginatedResult<T>> {
  const page = await request<BackendPage<T>>({ ...config, url, method: 'GET', params });
  return toPaginated(page);
}

export async function post<T>(url: string, body?: unknown, config?: ApiRequestConfig): Promise<T> {
  return request<T>({ ...config, url, method: 'POST', data: body });
}

export async function put<T>(url: string, body?: unknown, config?: ApiRequestConfig): Promise<T> {
  return request<T>({ ...config, url, method: 'PUT', data: body });
}

export async function patch<T>(url: string, body?: unknown, config?: ApiRequestConfig): Promise<T> {
  return request<T>({ ...config, url, method: 'PATCH', data: body });
}

export async function del<T>(url: string, body?: unknown, config?: ApiRequestConfig): Promise<T> {
  return request<T>({ ...config, url, method: 'DELETE', data: body });
}
