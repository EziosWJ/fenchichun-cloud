import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosHeaders } from 'axios';
import {
  apiClient,
  ApiError,
  generateIdempotencyKey,
  get,
  getPage,
  isConflictError,
  post,
  setAuthTokenProvider,
  setUnauthorizedHandler,
  toPaginated,
} from '@/services/api';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '0.1.0', extra: {} } },
}));

describe('services/api', () => {
  beforeEach(() => {
    setAuthTokenProvider(null);
    setUnauthorizedHandler(null);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('unwraps code === 200 envelope and avoids duplicate Bearer prefix', async () => {
    setAuthTokenProvider(() => ({
      tokenName: 'Authorization',
      tokenValue: 'Bearer token-abc',
      sessionVersion: 3,
    }));

    const spy = vi.spyOn(apiClient, 'request').mockResolvedValue({
      status: 200,
      data: { code: 200, message: 'success', data: { id: 42 } },
      headers: {},
      config: { headers: new AxiosHeaders() },
      statusText: 'OK',
    });

    const data = await get<{ id: number }>('/auth/me');
    expect(data.id).toBe(42);
    const reqConfig = spy.mock.calls[0]?.[0];
    const headers = reqConfig?.headers as AxiosHeaders;
    expect(headers.get('Authorization')).toBe('Bearer token-abc');
    expect(headers.get('X-Request-ID')).toBeTruthy();
  });

  it('throws ApiError with details when business code is not 200', async () => {
    vi.spyOn(apiClient, 'request').mockResolvedValue({
      status: 200,
      data: {
        code: 400,
        message: '参数校验失败',
        data: null,
        details: { field: 'amount', reason: 'must be positive' },
      },
      headers: {},
      config: { headers: new AxiosHeaders() },
      statusText: 'OK',
    });

    await expect(get('/finance/bills')).rejects.toMatchObject({
      name: 'ApiError',
      kind: 'client',
      code: 400,
      message: '参数校验失败',
      details: { field: 'amount', reason: 'must be positive' },
    });
  });

  it('transforms records to items in paginated responses', async () => {
    vi.spyOn(apiClient, 'request').mockResolvedValue({
      status: 200,
      data: {
        code: 200,
        message: 'success',
        data: { records: [{ id: 1 }, { id: 2 }], total: 20, page: 2, pageSize: 10 },
      },
      headers: {},
      config: { headers: new AxiosHeaders() },
      statusText: 'OK',
    });

    const page = await getPage<{ id: number }>('/finance/bills');
    expect(page).toEqual({
      items: [{ id: 1 }, { id: 2 }],
      total: 20,
      page: 2,
      pageSize: 10,
    });
    expect(toPaginated({ records: [] })).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
    });
  });

  it('passes request sessionVersion to unauthorized handler on 401', async () => {
    setAuthTokenProvider(() => ({
      tokenName: 'Authorization',
      tokenValue: 'Bearer old-token',
      sessionVersion: 7,
    }));
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);

    vi.spyOn(apiClient, 'request').mockRejectedValue(
      new ApiError('unauthorized', '登录失效', { status: 401, code: 401 }),
    );

    await expect(get('/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledWith(7);
  });

  it('attaches auto-generated or explicit Idempotency-Key header without leaking custom field', async () => {
    const spy = vi.spyOn(apiClient, 'request').mockResolvedValue({
      status: 200,
      data: { code: 200, message: 'success', data: { ok: true } },
      headers: {},
      config: { headers: new AxiosHeaders() },
      statusText: 'OK',
    });

    await post('/weighbridge/submit', { weight: 1200 }, { idempotencyKey: true });
    const firstConfig = spy.mock.calls[0]?.[0] as Record<string, unknown>;
    const firstHeaders = firstConfig.headers as AxiosHeaders;
    const autoKey = firstHeaders.get('Idempotency-Key') as string;
    expect(autoKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect('idempotencyKey' in firstConfig).toBe(false);

    await post('/weighbridge/submit', { weight: 1200 }, { idempotencyKey: 'retry-key-001' });
    const secondHeaders = spy.mock.calls[1]?.[0]?.headers as AxiosHeaders;
    expect(secondHeaders.get('Idempotency-Key')).toBe('retry-key-001');
    expect(generateIdempotencyKey()).not.toBe(autoKey);
  });

  it('generates a UUID v4 when the native runtime has no Web Crypto', () => {
    vi.stubGlobal('crypto', undefined);

    expect(generateIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('classifies HTTP/business 409 as conflict', async () => {
    vi.spyOn(apiClient, 'request').mockResolvedValue({
      status: 409,
      data: {
        code: 409,
        message: '版本冲突，请刷新',
        data: null,
        details: { currentVersion: 5 },
      },
      headers: {},
      config: { headers: new AxiosHeaders() },
      statusText: 'Conflict',
    });

    try {
      await post('/grain-intake/update', { version: 4 });
      expect.unreachable('should throw conflict error');
    } catch (error) {
      expect(isConflictError(error)).toBe(true);
      expect(error).toMatchObject({
        kind: 'conflict',
        code: 409,
        details: { currentVersion: 5 },
      });
    }
  });

  it('enforces JS timeout when underlying request never settles and aborts its signal', async () => {
    vi.useFakeTimers();
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(apiClient, 'request').mockImplementation((config) => {
      capturedSignal = config.signal as AbortSignal;
      return new Promise(() => {});
    });

    const pending = get('/auth/me', undefined, { timeout: 2500 });
    const caught = pending.catch((err) => err);
    await vi.advanceTimersByTimeAsync(2500);
    const error = await caught;

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      kind: 'timeout',
      message: '请求超时，请稍后重试',
    });
    expect(capturedSignal?.aborted).toBe(true);
  });

  it('omits Authorization and suppresses unauthorized handler when skipAuth is true', async () => {
    setAuthTokenProvider(() => ({
      tokenName: 'Authorization',
      tokenValue: 'Bearer stale-token',
      sessionVersion: 5,
    }));
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);

    const spy = vi.spyOn(apiClient, 'request').mockRejectedValue(
      new ApiError('unauthorized', '账号或密码错误', { status: 401, code: 401 }),
    );

    await expect(
      post('/auth/login', { username: 'a', password: 'b' }, { skipAuth: true, skipScopeAbort: true }),
    ).rejects.toMatchObject({
      kind: 'unauthorized',
      message: '账号或密码错误',
    });

    const reqConfig = spy.mock.calls[0]?.[0] as Record<string, unknown>;
    const headers = reqConfig.headers as AxiosHeaders;
    expect(headers.get('Authorization')).toBeUndefined();
    expect('skipAuth' in reqConfig).toBe(false);
    expect('skipScopeAbort' in reqConfig).toBe(false);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
