import { create } from 'zustand';
import { env, validateApiBaseUrl } from '@/config/env';
import { queryClient } from '@/lib/query';
import {
  fetchCurrentUserApi,
  fetchCurrentUserMenusApi,
  fetchCurrentUserPermissionsApi,
  loginApi,
  logoutApi,
} from '@/features/auth/api';
import type {
  AuthSessionSnapshot,
  CurrentUser,
  CurrentUserMenu,
  LoginInput,
} from '@/features/auth/types';
import { setApiBaseUrl, setAuthTokenProvider, setUnauthorizedHandler } from '@/services/api';
import { cancelSessionRequests } from '@/services/api/client';
import { dismissToast } from '@/components/feedback/toastStore';
import { kvStorage, secureStorage } from '@/services/storage';
import { useWorkspaceStore } from './workspace';

const SESSION_STORAGE_KEY = 'fenchichun.auth.session.v1';
const SERVER_URL_STORAGE_KEY = 'fenchichun.config.serverUrl.v1';

export type AuthStatus = 'hydrating' | 'restricted' | 'authenticated' | 'unauthenticated';

interface AuthState {
  status: AuthStatus;
  session: AuthSessionSnapshot | null;
  sessionVersion: number;
  serverUrl: string;
  user: CurrentUser | null;
  menus: CurrentUserMenu[];
  permissions: string[];
  notice: string | null;

  hydrate: () => Promise<void>;
  signIn: (input: LoginInput) => Promise<void>;
  revalidateContext: () => Promise<void>;
  refreshContext: () => Promise<void>;
  signOut: (notice?: string | null) => Promise<void>;
  handleUnauthorized: (requestSessionVersion: number) => Promise<void>;
  setServerUrl: (rawUrl: string) => Promise<{ ok: boolean; error?: string }>;
  clearNotice: () => void;
}

async function persistSession(session: AuthSessionSnapshot | null): Promise<void> {
  if (!session) {
    await secureStorage.removeItem(SESSION_STORAGE_KEY);
    return;
  }
  await secureStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

async function readPersistedSession(): Promise<AuthSessionSnapshot | null> {
  const raw = await secureStorage.getItem(SESSION_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AuthSessionSnapshot>;
    if (!parsed.tokenValue || !parsed.tokenName) return null;
    if (typeof parsed.expiresAt === 'number' && parsed.expiresAt <= Date.now()) {
      await secureStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return {
      tokenName: parsed.tokenName,
      tokenValue: parsed.tokenValue,
      expiresIn: typeof parsed.expiresIn === 'number' ? parsed.expiresIn : 7200,
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : Date.now() + 7200_000,
    };
  } catch {
    await secureStorage.removeItem(SESSION_STORAGE_KEY);
    return null;
  }
}

function clearScope() {
  cancelSessionRequests();
  void queryClient.cancelQueries();
  queryClient.clear();
  dismissToast();
  useWorkspaceStore.getState().reset();
}

const empty = { user: null, permissions: [], menus: [] };

export const useAuthStore = create<AuthState>((set, get) => {
  setAuthTokenProvider(() => {
    const { session, sessionVersion } = get();
    if (!session) return null;
    return {
      tokenName: session.tokenName,
      tokenValue: session.tokenValue,
      sessionVersion,
    };
  });

  setUnauthorizedHandler((requestSessionVersion) => {
    void get().handleUnauthorized(requestSessionVersion);
  });

  return {
    status: 'hydrating',
    session: null,
    sessionVersion: 0,
    serverUrl: env.defaultApiBaseUrl,
    user: null,
    menus: [],
    permissions: [],
    notice: null,

    async hydrate() {
      const version = get().sessionVersion;
      const saved = await kvStorage.getItem(SERVER_URL_STORAGE_KEY);
      const validated = saved ? validateApiBaseUrl(saved) : null;
      const serverUrl = validated?.valid ? validated.normalized : env.defaultApiBaseUrl;
      const session = await readPersistedSession();
      if (get().sessionVersion !== version) return;
      setApiBaseUrl(serverUrl);
      set({ serverUrl, session, status: session ? 'hydrating' : 'unauthenticated' });
      if (session) await get().refreshContext();
    },

    async signIn(input) {
      const version = get().sessionVersion + 1;
      clearScope();
      set({ ...empty, session: null, sessionVersion: version, notice: null });
      const result = await loginApi(input);
      if (get().sessionVersion !== version) return;
      const session = {
        ...result,
        tokenName: result.tokenName || 'Authorization',
        expiresAt: Date.now() + Math.max(result.expiresIn || 7200, 60) * 1000,
      };
      set({ session, status: 'hydrating' });
      await persistSession(session);
      if (get().sessionVersion === version) await get().refreshContext();
    },

    async revalidateContext() {
      const { user, sessionVersion, permissions } = get();
      if (!user) return;
      // Keep in-progress forms mounted unless the server changed the current scope.
      try {
        const current = await fetchCurrentUserApi();
        if (get().sessionVersion !== sessionVersion) return;
        const scope = (u: CurrentUser) =>
          JSON.stringify([
            u.id,
            u.appIdentity,
            u.customerParty,
            u.customerName,
            u.moduleIds,
            u.roles,
            u.dept,
          ]);
        if (scope(user) !== scope(current)) return get().refreshContext();
        if (current.appIdentity === 'employee') {
          const next = await fetchCurrentUserPermissionsApi();
          if (
            get().sessionVersion === sessionVersion &&
            JSON.stringify([...next].sort()) !== JSON.stringify([...permissions].sort())
          )
            await get().refreshContext();
        }
      } catch {
        // Temporary connection loss must not discard drafts. 401 is handled by the API client.
      }
    },

    async refreshContext() {
      if (!get().session) return;
      const version = get().sessionVersion + 1;
      const current = () => get().sessionVersion === version;
      clearScope();
      set({ ...empty, status: 'hydrating', sessionVersion: version });
      try {
        const user = await fetchCurrentUserApi();
        if (!current()) return;
        if (user.appIdentity === 'customer' && user.customerParty && user.customerName) {
          set({ status: 'authenticated', user, notice: null });
          return;
        }
        if (
          user.appIdentity !== 'employee' ||
          !Array.isArray(user.moduleIds) ||
          user.customerParty ||
          user.roles.some((r) => r.roleCode === 'DG_CUSTOMER')
        ) {
          set({
            status: 'restricted',
            notice:
              user.appIdentity === 'restricted' ? '客户绑定无效，请联系管理员' : '服务器未返回有效身份',
          });
          return;
        }
        const [permissions, menus] = await Promise.all([
          fetchCurrentUserPermissionsApi(),
          fetchCurrentUserMenusApi(),
        ]);
        if (!current()) return;
        await useWorkspaceStore.getState().loadForScope({
          serverUrl: get().serverUrl,
          userId: user.id,
          moduleIds: user.moduleIds,
        });
        if (current()) set({ status: 'authenticated', user, permissions, menus, notice: null });
      } catch {
        if (current()) set({ status: 'restricted', notice: '身份验证失败，请检查网络后重试' });
      }
    },

    async signOut(notice = null) {
      const version = get().sessionVersion + 1;
      const session = get().session;
      clearScope();
      set({ ...empty, status: 'hydrating', sessionVersion: version });
      const revoke = session ? logoutApi().catch(() => undefined) : undefined;
      set({ session: null });
      await Promise.all([persistSession(null), revoke]);
      if (get().sessionVersion === version) set({ status: 'unauthenticated', notice });
    },

    async handleUnauthorized(version) {
      if (get().sessionVersion !== version || !get().session) return;
      clearScope();
      set({
        ...empty,
        session: null,
        sessionVersion: version + 1,
        status: 'unauthenticated',
        notice: '登录状态已失效，请重新登录',
      });
      await persistSession(null);
    },

    async setServerUrl(rawUrl) {
      const check = validateApiBaseUrl(rawUrl);
      if (!check.valid) return { ok: false, error: check.error };
      if (get().serverUrl === check.normalized) return { ok: true };
      clearScope();
      setApiBaseUrl(check.normalized);
      set({
        ...empty,
        status: 'unauthenticated',
        serverUrl: check.normalized,
        session: null,
        notice: null,
        sessionVersion: get().sessionVersion + 1,
      });
      await persistSession(null);
      await kvStorage.setItem(SERVER_URL_STORAGE_KEY, check.normalized);
      return { ok: true };
    },

    clearNotice() {
      set({ notice: null });
    },
  };
});
