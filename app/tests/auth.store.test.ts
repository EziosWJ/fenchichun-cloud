import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import { apiClient, ApiError } from '@/services/api';
import { env } from '@/config/env';
import { kvStorage, secureStorage } from '@/services/storage';
import { useAuthStore, type AuthStatus } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '0.1.0', extra: {} } },
}));

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: vi.fn(),
}));

vi.mock('drizzle-orm/expo-sqlite', () => ({
  drizzle: vi.fn(),
}));

vi.mock('expo-sqlite/kv-store', () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

describe('stores/auth & stores/workspace', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await useAuthStore.getState().signOut();
    useWorkspaceStore.getState().reset();
  });

  it('signs in, loads user/permissions, and updates workspace scope', async () => {
    const spy = vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
      if (config.url === '/auth/login') {
        return {
          status: 200,
          data: {
            code: 200,
            message: 'success',
            data: { tokenName: 'Authorization', tokenValue: 'Bearer jwt-1', expiresIn: 7200 },
          },
          headers: {},
          config: { headers: new AxiosHeaders() },
          statusText: 'OK',
        };
      }
      if (config.url === '/auth/me') {
        return {
          status: 200,
          data: {
            code: 200,
            message: 'success',
            data: {
              id: 9,
              appIdentity: 'employee',
              moduleIds: ['finance-requests'],
              username: 'fin_user',
              nickname: '张会计',
              avatar: null,
              phone: null,
              email: null,
              dept: { id: 2, deptName: '财务部', deptCode: 'FIN' },
              roles: [{ id: 3, roleName: '财务', roleCode: 'FINANCE' }],
              lastLoginTime: null,
              lastLoginIp: null,
            },
          },
          headers: {},
          config: { headers: new AxiosHeaders() },
          statusText: 'OK',
        };
      }
      if (config.url === '/auth/permissions') {
        return {
          status: 200,
          data: { code: 200, message: 'success', data: ['finance:read'] },
          headers: {},
          config: { headers: new AxiosHeaders() },
          statusText: 'OK',
        };
      }
      return {
        status: 200,
        data: { code: 200, message: 'success', data: [] },
        headers: {},
        config: { headers: new AxiosHeaders() },
        statusText: 'OK',
      };
    });

    await useAuthStore.getState().signIn({ username: 'fin_user', password: '123' });

    const state = useAuthStore.getState();
    expect(state.status).toBe('authenticated');
    expect(state.user?.nickname).toBe('张会计');
    expect(state.permissions).toEqual(['finance:read']);
    expect(spy).toHaveBeenCalled();

    await useWorkspaceStore.getState().setActiveFactory(1, '一厂');
    expect(useWorkspaceStore.getState().activeFactoryName).toBe('一厂');

    // 旧会话版本号的 401 不应清除当前新会话
    await state.handleUnauthorized(state.sessionVersion - 1);
    expect(useAuthStore.getState().status).toBe('authenticated');

    // 匹配版本号的 401 清除会话并写提示
    await state.handleUnauthorized(state.sessionVersion);
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().notice).toContain('登录状态已失效');
    expect(useWorkspaceStore.getState().activeFactoryName).toBeNull();
  });

  it('switches serverUrl and resets session', async () => {
    const res = await useAuthStore.getState().setServerUrl('http://192.168.1.88:8100/');
    expect(res.ok).toBe(true);
    expect(useAuthStore.getState().serverUrl).toBe('http://192.168.1.88:8100');
  });

  it('falls back to defaultApiBaseUrl when persisted serverUrl is invalid on hydrate', async () => {
    vi.spyOn(kvStorage, 'getItem').mockImplementation(async (key) =>
      key === 'fenchichun.config.serverUrl.v1' ? 'ftp://invalid.example.com' : null,
    );
    await useAuthStore.getState().hydrate();
    expect(useAuthStore.getState().serverUrl).toBe(env.defaultApiBaseUrl);
  });

  it('ignores persisted serverUrl and blocks setServerUrl when server config is disabled', async () => {
    const prevCanConfigure = env.canConfigureServerUrl;
    env.canConfigureServerUrl = false;
    try {
      vi.spyOn(kvStorage, 'getItem').mockImplementation(async (key) =>
        key === 'fenchichun.config.serverUrl.v1' ? 'http://192.168.1.99:8100' : null,
      );
      const removeKvSpy = vi.spyOn(kvStorage, 'removeItem');
      const removeSecureSpy = vi.spyOn(secureStorage, 'removeItem');
      vi.spyOn(secureStorage, 'getItem').mockResolvedValue(
        JSON.stringify({
          tokenName: 'Authorization',
          tokenValue: 'Bearer jwt-old-backend',
          expiresIn: 7200,
          expiresAt: Date.now() + 7200_000,
          serverUrl: 'http://192.168.1.99:8100',
        }),
      );
      const requestSpy = vi.spyOn(apiClient, 'request');

      await useAuthStore.getState().hydrate();
      expect(useAuthStore.getState().serverUrl).toBe(env.defaultApiBaseUrl);
      expect(useAuthStore.getState().status).toBe('unauthenticated');
      expect(useAuthStore.getState().session).toBeNull();
      expect(requestSpy).not.toHaveBeenCalled();
      expect(removeSecureSpy).toHaveBeenCalledWith('fenchichun.auth.session.v1');
      expect(removeKvSpy).toHaveBeenCalledWith('fenchichun.config.serverUrl.v1');

      const res = await useAuthStore.getState().setServerUrl('https://other.example.com');
      expect(res.ok).toBe(false);
      expect(useAuthStore.getState().serverUrl).toBe(env.defaultApiBaseUrl);
    } finally {
      env.canConfigureServerUrl = prevCanConfigure;
    }
  });

  it('clears legacy session without serverUrl when persisted serverUrl mismatches target', async () => {
    const prevCanConfigure = env.canConfigureServerUrl;
    env.canConfigureServerUrl = false;
    try {
      vi.spyOn(kvStorage, 'getItem').mockImplementation(async (key) =>
        key === 'fenchichun.config.serverUrl.v1' ? 'http://192.168.1.99:8100' : null,
      );
      vi.spyOn(secureStorage, 'getItem').mockResolvedValue(
        JSON.stringify({
          tokenName: 'Authorization',
          tokenValue: 'Bearer jwt-legacy-other-server',
          expiresIn: 7200,
          expiresAt: Date.now() + 7200_000,
        }),
      );
      const requestSpy = vi.spyOn(apiClient, 'request');

      await useAuthStore.getState().hydrate();
      expect(useAuthStore.getState().status).toBe('unauthenticated');
      expect(useAuthStore.getState().session).toBeNull();
      expect(requestSpy).not.toHaveBeenCalled();
    } finally {
      env.canConfigureServerUrl = prevCanConfigure;
    }
  });
});

describe('会话隔离', () => {
  const auth = useAuthStore.getState;
  beforeEach(async () => {
    await auth().handleUnauthorized(auth().sessionVersion);
    vi.restoreAllMocks();
  });

  function server(me: () => unknown) {
    return vi.spyOn(apiClient, 'request').mockImplementation(async (config) => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: {
        code: 200,
        message: 'success',
        data:
          config.url === '/auth/login'
            ? { tokenName: 'Authorization', tokenValue: 'test', expiresIn: 3600 }
            : config.url === '/auth/me'
              ? await me()
              : [],
      },
    }));
  }
  const login = () => auth().signIn({ username: 'user', password: 'password' });
  const customer = {
    id: 1,
    roles: [{ roleCode: 'ADMIN' }, { roleCode: 'DG_CUSTOMER' }],
    appIdentity: 'customer',
    customerParty: 'A',
    customerName: '甲',
  };
  it.each([
    {},
    { appIdentity: 'restricted' },
    { ...customer, customerParty: '' },
    { ...customer, appIdentity: 'employee', customerParty: '', moduleIds: [] },
  ])('拒绝不完整或矛盾的身份 %o', async (data) => {
    const spy = server(() => data);
    await login();
    expect(auth().status).toBe('restricted');
    expect(spy.mock.calls.map(([arg]) => arg.url)).toEqual(['/auth/login', '/auth/me']);
  });
  it('混合身份不预取员工接口，恢复连接时换绑清除会话范围', async () => {
    let party = 'A';
    const spy = server(() => ({ ...customer, customerParty: party }));
    await login();
    const version = auth().sessionVersion;
    expect(auth().user?.appIdentity).toBe('customer');
    party = 'B';
    await auth().revalidateContext();
    expect(auth().user?.customerParty).toBe('B');
    expect(auth().sessionVersion).toBeGreaterThan(version);
    expect(spy.mock.calls.every(([arg]) => ['/auth/login', '/auth/me'].includes(arg.url!))).toBe(true);
  });
  it('身份请求迟到不覆盖新服务器', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const spy = server(async () => {
      await pending;
      return customer;
    });
    const completion = login();
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    await auth().setServerUrl('http://192.168.1.22:8100');
    finish();
    await completion;
    expect(auth().status).toBe('unauthenticated');
    expect(auth().user).toBeNull();
  });
  it('最近使用仅保留四个已授权入口并随账号隔离', async () => {
    const workspace = useWorkspaceStore.getState;
    const scope = { serverUrl: 'https://example.test', userId: 1, moduleIds: ['A', 'B', 'C', 'D', 'E'] };
    await workspace().loadForScope(scope);
    for (const id of 'ABCDECF') await workspace().recordRecent(id);
    expect(workspace().recent).toEqual(['C', 'E', 'D', 'B']);
    const key = workspace().scopeKey;
    await workspace().loadForScope({ ...scope, userId: 2 });
    expect(workspace().scopeKey).not.toBe(key);
    expect(workspace().recent).toEqual([]);
  });
});

describe('登录失败提示与手机恢复登录韧性', () => {
  const employeeUser = {
    id: 9,
    appIdentity: 'employee',
    moduleIds: ['finance-requests'],
    username: 'fin_user',
    nickname: '张会计',
    avatar: null,
    phone: null,
    email: null,
    dept: { id: 2, deptName: '财务部', deptCode: 'FIN' },
    roles: [{ id: 3, roleName: '财务', roleCode: 'FINANCE' }],
    lastLoginTime: null,
    lastLoginIp: null,
  };

  function okResponse(data: unknown) {
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: { code: 200, message: 'success', data },
    };
  }

  function mockEmployeeApis() {
    return vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
      if (config.url === '/auth/login') {
        return okResponse({ tokenName: 'Authorization', tokenValue: 'Bearer jwt-1', expiresIn: 7200 });
      }
      if (config.url === '/auth/me') {
        return okResponse(employeeUser);
      }
      if (config.url === '/auth/permissions') {
        return okResponse(['finance:read']);
      }
      return okResponse([]);
    });
  }

  beforeEach(async () => {
    vi.restoreAllMocks();
    await useAuthStore.getState().handleUnauthorized(useAuthStore.getState().sessionVersion);
    useAuthStore.getState().clearNotice();
    useWorkspaceStore.getState().reset();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await useAuthStore.getState().handleUnauthorized(useAuthStore.getState().sessionVersion);
    useAuthStore.getState().clearNotice();
    vi.restoreAllMocks();
  });

  it('signIn 失败（密码错误/网络异常）时抛出 ApiError 且不递增 sessionVersion', async () => {
    const startVersion = useAuthStore.getState().sessionVersion;

    vi.spyOn(apiClient, 'request').mockResolvedValueOnce({
      status: 200,
      statusText: 'OK',
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: { code: 400, message: '用户名或密码错误', data: null },
    });

    await expect(
      useAuthStore.getState().signIn({ username: 'fin_user', password: 'wrong' }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      kind: 'client',
      message: '用户名或密码错误',
    });
    expect(useAuthStore.getState().sessionVersion).toBe(startVersion);
    expect(useAuthStore.getState().status).toBe('unauthenticated');

    vi.spyOn(apiClient, 'request').mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'));
    await expect(
      useAuthStore.getState().signIn({ username: 'fin_user', password: '123' }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      kind: 'network',
    });
    expect(useAuthStore.getState().sessionVersion).toBe(startVersion);
    expect(useAuthStore.getState().status).toBe('unauthenticated');
  });

  it('signIn 飞行中被 setServerUrl 打断后不会覆盖新服务器', async () => {
    let finishLogin!: () => void;
    const loginPending = new Promise<void>((resolve) => {
      finishLogin = resolve;
    });
    const spy = vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
      if (config.url === '/auth/login') {
        await loginPending;
        return okResponse({ tokenName: 'Authorization', tokenValue: 'Bearer jwt-stale', expiresIn: 7200 });
      }
      return okResponse(employeeUser);
    });

    const attempt = useAuthStore.getState().signIn({ username: 'fin_user', password: '123' });
    const rejected = expect(attempt).rejects.toMatchObject({ kind: 'canceled' });
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await useAuthStore.getState().setServerUrl('http://192.168.1.99:8100');
    finishLogin();
    await rejected;

    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().session).toBeNull();
    expect(useAuthStore.getState().serverUrl).toBe('http://192.168.1.99:8100');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('hydrate 遇到偶发网络抖动时自动重试并成功恢复登录', async () => {
    vi.useFakeTimers();
    vi.spyOn(secureStorage, 'getItem').mockResolvedValue(
      JSON.stringify({
        tokenName: 'Authorization',
        tokenValue: 'Bearer jwt-retry',
        expiresIn: 7200,
        expiresAt: Date.now() + 7200_000,
      }),
    );

    let meCalls = 0;
    vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
      if (config.url === '/auth/me') {
        meCalls += 1;
        if (meCalls === 1) {
          throw new AxiosError('Network Error', 'ERR_NETWORK');
        }
        return okResponse(employeeUser);
      }
      if (config.url === '/auth/permissions') {
        return okResponse(['finance:read']);
      }
      return okResponse([]);
    });

    const hydrating = useAuthStore.getState().hydrate();
    await vi.advanceTimersByTimeAsync(1_000);
    await hydrating;

    expect(meCalls).toBe(2);
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().restrictedKind).toBeNull();
    expect(useAuthStore.getState().user?.id).toBe(9);
  });

  it('hydrate 持续网络失败后进入可恢复受限态，并在 revalidateContext 时自动恢复', async () => {
    vi.useFakeTimers();
    vi.spyOn(secureStorage, 'getItem').mockResolvedValue(
      JSON.stringify({
        tokenName: 'Authorization',
        tokenValue: 'Bearer jwt-recover',
        expiresIn: 7200,
        expiresAt: Date.now() + 7200_000,
      }),
    );

    let meCalls = 0;
    vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
      if (config.url === '/auth/me') {
        meCalls += 1;
        if (meCalls <= 3) {
          throw new AxiosError('Network Error', 'ERR_NETWORK');
        }
        return okResponse(employeeUser);
      }
      if (config.url === '/auth/permissions') {
        return okResponse(['finance:read']);
      }
      return okResponse([]);
    });

    const hydrating = useAuthStore.getState().hydrate();
    await vi.advanceTimersByTimeAsync(2_500);
    await hydrating;

    expect(meCalls).toBe(3);
    expect(useAuthStore.getState().status).toBe('restricted');
    expect(useAuthStore.getState().restrictedKind).toBe('recoverable');
    expect(useAuthStore.getState().notice).toContain('网络连接失败');

    await useAuthStore.getState().revalidateContext();
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().restrictedKind).toBeNull();
    expect(useAuthStore.getState().user?.id).toBe(9);
  });

  it('已处于 authenticated 时重复调用 hydrate 不会回退到 hydrating', async () => {
    mockEmployeeApis();
    await useAuthStore.getState().signIn({ username: 'fin_user', password: '123' });
    const version = useAuthStore.getState().sessionVersion;

    const statuses: AuthStatus[] = [];
    const unsubscribe = useAuthStore.subscribe((state) => {
      statuses.push(state.status);
    });

    const pendingHydrate = useAuthStore.getState().hydrate();
    expect(useAuthStore.getState().status).toBe('authenticated');
    await pendingHydrate;
    unsubscribe();

    expect(statuses).not.toContain('hydrating');
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().sessionVersion).toBe(version);
  });

  it('本地会话已过期时 hydrate 清理存储并提示重新登录', async () => {
    vi.spyOn(secureStorage, 'getItem').mockResolvedValue(
      JSON.stringify({
        tokenName: 'Authorization',
        tokenValue: 'Bearer jwt-expired',
        expiresIn: 7200,
        expiresAt: Date.now() - 10_000,
      }),
    );
    const removeSpy = vi.spyOn(secureStorage, 'removeItem');

    await useAuthStore.getState().hydrate();

    expect(removeSpy).toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().session).toBeNull();
    expect(useAuthStore.getState().notice).toContain('登录状态已失效');
  });

  it('signOut 在 /auth/logout 挂起时仍立即转为 unauthenticated 且不经过 hydrating', async () => {
    let finishLogout!: () => void;
    const logoutPending = new Promise<void>((resolve) => {
      finishLogout = resolve;
    });
    vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
      if (config.url === '/auth/login') {
        return okResponse({ tokenName: 'Authorization', tokenValue: 'Bearer jwt-1', expiresIn: 7200 });
      }
      if (config.url === '/auth/me') {
        return okResponse(employeeUser);
      }
      if (config.url === '/auth/logout') {
        await logoutPending;
        return okResponse(null);
      }
      return okResponse([]);
    });

    await useAuthStore.getState().signIn({ username: 'fin_user', password: '123' });

    const statuses: AuthStatus[] = [];
    const unsubscribe = useAuthStore.subscribe((state) => {
      statuses.push(state.status);
    });

    await useAuthStore.getState().signOut();
    unsubscribe();

    expect(statuses).not.toContain('hydrating');
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().session).toBeNull();
    finishLogout();
  });

  it('refreshContext 在 session 为空且处于 hydrating 时回落到 unauthenticated', async () => {
    useAuthStore.setState({ session: null, status: 'hydrating', restrictedKind: null });
    await useAuthStore.getState().refreshContext();
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().restrictedKind).toBeNull();
  });

  it('useWorkspaceStore.loadForScope 失败时不阻断登录恢复', async () => {
    mockEmployeeApis();
    vi.spyOn(useWorkspaceStore.getState(), 'loadForScope').mockRejectedValueOnce(
      new ApiError('unknown', 'kv failure'),
    );

    await useAuthStore.getState().signIn({ username: 'fin_user', password: '123' });

    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().restrictedKind).toBeNull();
    expect(useAuthStore.getState().user?.id).toBe(9);
  });
});
