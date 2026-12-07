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
import {
  setApiBaseUrl,
  setAuthTokenProvider,
  setUnauthorizedHandler,
} from '@/services/api';
import { logger } from '@/services/logger';
import { kvStorage, secureStorage } from '@/services/storage';
import { useWorkspaceStore } from './workspace';

const SESSION_STORAGE_KEY = 'fenchichun.auth.session.v1';
const SERVER_URL_STORAGE_KEY = 'fenchichun.config.serverUrl.v1';

export type AuthStatus = 'hydrating' | 'authenticated' | 'unauthenticated';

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
      const savedServerUrl = await kvStorage.getItem(SERVER_URL_STORAGE_KEY);
      const effectiveServerUrl = savedServerUrl
        ? validateApiBaseUrl(savedServerUrl).normalized || env.defaultApiBaseUrl
        : env.defaultApiBaseUrl;
      setApiBaseUrl(effectiveServerUrl);

      const savedSession = await readPersistedSession();
      if (!savedSession) {
        set({
          status: 'unauthenticated',
          serverUrl: effectiveServerUrl,
          session: null,
          user: null,
          menus: [],
          permissions: [],
        });
        return;
      }

      const nextVersion = get().sessionVersion + 1;
      set({
        serverUrl: effectiveServerUrl,
        session: savedSession,
        sessionVersion: nextVersion,
      });

      try {
        const [user, permissions, menus] = await Promise.all([
          fetchCurrentUserApi(),
          fetchCurrentUserPermissionsApi().catch(() => [] as string[]),
          fetchCurrentUserMenusApi().catch(() => [] as CurrentUserMenu[]),
        ]);

        if (get().sessionVersion !== nextVersion) return;

        await useWorkspaceStore.getState().loadForScope({
          serverUrl: effectiveServerUrl,
          userId: user.id,
        });

        set({
          status: 'authenticated',
          user,
          permissions,
          menus,
          notice: null,
        });
        logger.info('auth.store', 'Session hydrated successfully', {
          context: { userId: user.id, roleCount: user.roles.length },
        });
      } catch {
        if (get().sessionVersion !== nextVersion) return;
        await persistSession(null);
        queryClient.clear();
        useWorkspaceStore.getState().reset();
        set({
          status: 'unauthenticated',
          session: null,
          user: null,
          menus: [],
          permissions: [],
        });
      }
    },

    async signIn(input) {
      const result = await loginApi(input);
      const expiresInMs = Math.max(result.expiresIn || 7200, 60) * 1000;
      const session: AuthSessionSnapshot = {
        tokenName: result.tokenName || 'Authorization',
        tokenValue: result.tokenValue,
        expiresIn: result.expiresIn,
        expiresAt: Date.now() + expiresInMs,
      };
      const nextVersion = get().sessionVersion + 1;
      set({
        session,
        sessionVersion: nextVersion,
        notice: null,
      });
      await persistSession(session);

      try {
        const [user, permissions, menus] = await Promise.all([
          fetchCurrentUserApi(),
          fetchCurrentUserPermissionsApi().catch(() => [] as string[]),
          fetchCurrentUserMenusApi().catch(() => [] as CurrentUserMenu[]),
        ]);

        if (get().sessionVersion !== nextVersion) return;

        await useWorkspaceStore.getState().loadForScope({
          serverUrl: get().serverUrl,
          userId: user.id,
        });

        set({
          status: 'authenticated',
          user,
          permissions,
          menus,
        });
        logger.info('auth.store', 'User signed in', {
          context: { userId: user.id },
        });
      } catch (error) {
        await persistSession(null);
        set({
          status: 'unauthenticated',
          session: null,
          user: null,
          menus: [],
          permissions: [],
        });
        throw error;
      }
    },

    async refreshContext() {
      const { session, sessionVersion } = get();
      if (!session) return;
      const [user, permissions, menus] = await Promise.all([
        fetchCurrentUserApi(),
        fetchCurrentUserPermissionsApi().catch(() => [] as string[]),
        fetchCurrentUserMenusApi().catch(() => [] as CurrentUserMenu[]),
      ]);
      if (get().sessionVersion !== sessionVersion) return;
      set({ user, permissions, menus });
    },

    async signOut(notice = null) {
      const hasSession = Boolean(get().session);
      const nextVersion = get().sessionVersion + 1;
      if (hasSession) {
        try {
          await logoutApi();
        } catch {
          // 尽力吊销服务端会话，失败不阻塞本地清理
        }
      }
      await persistSession(null);
      queryClient.clear();
      useWorkspaceStore.getState().reset();
      set({
        status: 'unauthenticated',
        session: null,
        sessionVersion: nextVersion,
        user: null,
        menus: [],
        permissions: [],
        notice,
      });
      logger.info('auth.store', 'User signed out');
    },

    async handleUnauthorized(requestSessionVersion) {
      const current = get();
      if (current.sessionVersion !== requestSessionVersion || !current.session) {
        return;
      }
      const nextVersion = current.sessionVersion + 1;
      await persistSession(null);
      queryClient.clear();
      useWorkspaceStore.getState().reset();
      set({
        status: 'unauthenticated',
        session: null,
        sessionVersion: nextVersion,
        user: null,
        menus: [],
        permissions: [],
        notice: '登录状态已失效，请重新登录',
      });
      logger.warn('auth.store', 'Session cleared after 401 unauthorized response');
    },

    async setServerUrl(rawUrl) {
      const check = validateApiBaseUrl(rawUrl);
      if (!check.valid) {
        return { ok: false, error: check.error };
      }

      const previousUrl = get().serverUrl;
      if (previousUrl === check.normalized) {
        return { ok: true };
      }

      const nextVersion = get().sessionVersion + 1;
      await persistSession(null);
      await kvStorage.setItem(SERVER_URL_STORAGE_KEY, check.normalized);
      setApiBaseUrl(check.normalized);
      queryClient.clear();
      useWorkspaceStore.getState().reset();

      set({
        status: 'unauthenticated',
        serverUrl: check.normalized,
        session: null,
        sessionVersion: nextVersion,
        user: null,
        menus: [],
        permissions: [],
        notice: null,
      });
      logger.info('auth.store', 'Server URL switched and session cleared', {
        context: { serverUrl: check.normalized },
      });
      return { ok: true };
    },

    clearNotice() {
      set({ notice: null });
    },
  };
});
