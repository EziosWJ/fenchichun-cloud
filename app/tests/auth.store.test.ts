import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosHeaders } from 'axios';
import { apiClient } from '@/services/api';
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
});
