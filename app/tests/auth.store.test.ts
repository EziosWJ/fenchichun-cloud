import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosHeaders } from 'axios';
import { apiClient } from '@/services/api';
import { env } from '@/config/env';
import { kvStorage } from '@/services/storage';
import { useAuthStore } from '@/stores/auth';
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
