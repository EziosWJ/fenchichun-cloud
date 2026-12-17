import { create } from 'zustand';
import { env, normalizeBaseUrl, validateApiBaseUrl } from '@/config/env';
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
  ApiError,
  isRetryableApiError,
  normalizeApiError,
  setApiBaseUrl,
  setAuthTokenProvider,
  setUnauthorizedHandler,
} from '@/services/api';
import { cancelSessionRequests } from '@/services/api/client';
import { dismissToast } from '@/components/feedback/toastStore';
import { logger } from '@/services/logger';
import { kvStorage, secureStorage } from '@/services/storage';
import { useWorkspaceStore } from './workspace';

const SESSION_STORAGE_KEY = 'fenchichun.auth.session.v1';
const SERVER_URL_STORAGE_KEY = 'fenchichun.config.serverUrl.v1';

const REFRESH_BUDGET_MS = 14_000;
const REFRESH_REQUEST_MAX_TIMEOUT_MS = 8_000;
const REFRESH_REQUEST_MIN_TIMEOUT_MS = 3_000;
const REFRESH_BACKOFF_MS = [600, 1_200] as const;
const REFRESH_TIMEOUT_RETRY_THRESHOLD_MS = 4_000;

export type AuthStatus = 'hydrating' | 'restricted' | 'authenticated' | 'unauthenticated';
export type AuthRestrictedKind = 'recoverable' | 'identity' | null;

interface AuthState {
  status: AuthStatus;
  restrictedKind: AuthRestrictedKind;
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

async function readPersistedSession(
  expectedServerUrl: string,
  legacyServerUrl?: string | null,
): Promise<{
  session: AuthSessionSnapshot | null;
  expired: boolean;
}> {
  const raw = await secureStorage.getItem(SESSION_STORAGE_KEY);
  if (!raw) return { session: null, expired: false };
  try {
    const parsed = JSON.parse(raw) as Partial<AuthSessionSnapshot>;
    if (!parsed.tokenValue || !parsed.tokenName) return { session: null, expired: false };
    if (typeof parsed.expiresAt === 'number' && parsed.expiresAt <= Date.now()) {
      await secureStorage.removeItem(SESSION_STORAGE_KEY);
      return { session: null, expired: true };
    }
    const targetUrl = normalizeBaseUrl(expectedServerUrl);
    const sessionUrl = typeof parsed.serverUrl === 'string' ? normalizeBaseUrl(parsed.serverUrl) : '';
    const legacyUrl = typeof legacyServerUrl === 'string' ? normalizeBaseUrl(legacyServerUrl) : '';
    if (sessionUrl ? sessionUrl !== targetUrl : Boolean(legacyUrl && legacyUrl !== targetUrl)) {
      await secureStorage.removeItem(SESSION_STORAGE_KEY);
      return { session: null, expired: false };
    }
    return {
      session: {
        tokenName: parsed.tokenName,
        tokenValue: parsed.tokenValue,
        expiresIn: typeof parsed.expiresIn === 'number' ? parsed.expiresIn : 7200,
        expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : Date.now() + 7200_000,
        serverUrl: sessionUrl || targetUrl,
      },
      expired: false,
    };
  } catch {
    await secureStorage.removeItem(SESSION_STORAGE_KEY);
    return { session: null, expired: false };
  }
}

function clearScope() {
  cancelSessionRequests();
  void queryClient.cancelQueries();
  queryClient.clear();
  dismissToast();
  useWorkspaceStore.getState().reset();
}

function formatRefreshErrorNotice(apiError: ApiError): string {
  switch (apiError.kind) {
    case 'timeout':
      return '恢复登录超时，请检查网络后重试';
    case 'network':
      return '网络连接失败，请检查网络后重试';
    case 'server':
      return '服务暂时不可用，请稍后重试';
    default:
      return apiError.message || '恢复登录失败，请检查网络后重试';
  }
}

async function runWithBudget<T>(
  deadline: number,
  isCurrent: () => boolean,
  fn: (timeoutMs: number) => Promise<T>,
): Promise<T> {
  let networkOrServerRetries = 0;
  let timeoutRetries = 0;

  while (true) {
    if (!isCurrent()) {
      throw new ApiError('canceled', '会话已切换');
    }
    const remaining = deadline - Date.now();
    const timeoutMs = Math.min(
      REFRESH_REQUEST_MAX_TIMEOUT_MS,
      Math.max(REFRESH_REQUEST_MIN_TIMEOUT_MS, remaining),
    );
    try {
      return await fn(timeoutMs);
    } catch (error) {
      if (!isCurrent()) {
        throw error;
      }
      const apiError = normalizeApiError(error);
      if (!isRetryableApiError(apiError)) {
        throw apiError;
      }

      const nowRemaining = deadline - Date.now();
      if (apiError.kind === 'timeout') {
        if (timeoutRetries >= 1 || nowRemaining < REFRESH_TIMEOUT_RETRY_THRESHOLD_MS) {
          throw apiError;
        }
        timeoutRetries += 1;
        continue;
      }

      const waitMs = REFRESH_BACKOFF_MS[networkOrServerRetries];
      if (waitMs === undefined || nowRemaining - waitMs < REFRESH_REQUEST_MIN_TIMEOUT_MS) {
        throw apiError;
      }
      networkOrServerRetries += 1;
      await new Promise<void>((resolve) => {
        setTimeout(resolve, waitMs);
      });
      if (!isCurrent()) {
        throw new ApiError('canceled', '会话已切换');
      }
    }
  }
}

const empty = { user: null, permissions: [], menus: [] };

export const useAuthStore = create<AuthState>((set, get) => {
  let loginAttempt = 0;
  let hydrateInFlight: Promise<void> | null = null;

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
    restrictedKind: null,
    session: null,
    sessionVersion: 0,
    serverUrl: env.defaultApiBaseUrl,
    user: null,
    menus: [],
    permissions: [],
    notice: null,

    async hydrate() {
      if (hydrateInFlight) {
        return hydrateInFlight;
      }

      const state = get();
      if (state.status === 'authenticated' && state.session && state.user) {
        void get().revalidateContext();
        return;
      }
      if (state.status === 'restricted' && state.restrictedKind === 'recoverable' && state.session) {
        return get().refreshContext();
      }

      const run = (async () => {
        const version = get().sessionVersion;
        try {
          const saved = await kvStorage.getItem(SERVER_URL_STORAGE_KEY);
          let serverUrl = normalizeBaseUrl(env.defaultApiBaseUrl);
          if (env.canConfigureServerUrl) {
            const validated = saved ? validateApiBaseUrl(saved) : null;
            if (validated?.valid) {
              serverUrl = validated.normalized;
            }
          }
          const { session, expired } = await readPersistedSession(serverUrl, saved);
          if (get().sessionVersion !== version) return;
          if (!env.canConfigureServerUrl && saved) {
            await kvStorage.removeItem(SERVER_URL_STORAGE_KEY);
          }
          setApiBaseUrl(serverUrl);
          if (!session) {
            set({
              serverUrl,
              session: null,
              status: 'unauthenticated',
              restrictedKind: null,
              notice: expired ? '登录状态已失效，请重新登录' : get().notice,
            });
            return;
          }
          set({
            serverUrl,
            session,
            status: 'hydrating',
            restrictedKind: null,
          });
          await get().refreshContext();
        } catch (error) {
          logger.warn('auth.store', 'Hydrate auth failed', {
            context: { error },
          });
          const latest = get();
          if (latest.sessionVersion === version && latest.status === 'hydrating') {
            if (latest.session) {
              set({
                status: 'restricted',
                restrictedKind: 'recoverable',
                notice: '恢复登录失败，请检查网络后重试',
              });
            } else {
              set({
                status: 'unauthenticated',
                restrictedKind: null,
              });
            }
          }
        } finally {
          hydrateInFlight = null;
        }
      })();

      hydrateInFlight = run;
      return run;
    },

    async signIn(input) {
      const attempt = ++loginAttempt;
      const startVersion = get().sessionVersion;
      if (get().notice) {
        set({ notice: null });
      }
      const result = await loginApi(input);
      if (attempt !== loginAttempt || get().sessionVersion !== startVersion) return;

      const version = get().sessionVersion + 1;
      clearScope();
      const session: AuthSessionSnapshot = {
        ...result,
        tokenName: result.tokenName || 'Authorization',
        expiresAt: Date.now() + Math.max(result.expiresIn || 7200, 60) * 1000,
        serverUrl: normalizeBaseUrl(get().serverUrl || env.defaultApiBaseUrl),
      };
      set({
        ...empty,
        session,
        sessionVersion: version,
        status: 'hydrating',
        restrictedKind: null,
        notice: null,
      });
      await persistSession(session);
      if (get().sessionVersion === version) {
        await get().refreshContext();
      }
    },

    async revalidateContext() {
      const { status, restrictedKind, session, user, sessionVersion, permissions } = get();
      if (status === 'restricted' && restrictedKind === 'recoverable' && session) {
        await get().refreshContext();
        return;
      }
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
      if (!get().session) {
        const currentStatus = get().status;
        if (currentStatus === 'hydrating' || currentStatus === 'restricted') {
          set({ ...empty, status: 'unauthenticated', restrictedKind: null });
        }
        return;
      }

      const version = get().sessionVersion + 1;
      const current = () => get().sessionVersion === version;
      const deadline = Date.now() + REFRESH_BUDGET_MS;
      clearScope();
      set({ ...empty, status: 'hydrating', restrictedKind: null, sessionVersion: version });

      try {
        const user = await runWithBudget(deadline, current, (timeout) =>
          fetchCurrentUserApi({ timeout }),
        );
        if (!current()) return;
        if (user.appIdentity === 'customer' && user.customerParty && user.customerName) {
          set({ status: 'authenticated', restrictedKind: null, user, notice: null });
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
            restrictedKind: 'identity',
            notice:
              user.appIdentity === 'restricted' ? '客户绑定无效，请联系管理员' : '服务器未返回有效身份',
          });
          return;
        }
        const [permissions, menus] = await runWithBudget(deadline, current, (timeout) =>
          Promise.all([
            fetchCurrentUserPermissionsApi({ timeout }),
            fetchCurrentUserMenusApi({ timeout }),
          ]),
        );
        if (!current()) return;
        try {
          await useWorkspaceStore.getState().loadForScope({
            serverUrl: get().serverUrl,
            userId: user.id,
            moduleIds: user.moduleIds,
          });
        } catch (workspaceError) {
          logger.warn('auth.store', 'Failed to load workspace scope', {
            context: { userId: user.id, error: workspaceError },
          });
        }
        if (current()) {
          set({
            status: 'authenticated',
            restrictedKind: null,
            user,
            permissions,
            menus,
            notice: null,
          });
        }
      } catch (error) {
        if (!current()) return;
        const apiError = normalizeApiError(error);
        logger.warn('auth.store', 'Refresh auth context failed', {
          errorCode: apiError.code ?? apiError.status,
          context: { kind: apiError.kind, message: apiError.message },
        });
        set({
          status: 'restricted',
          restrictedKind: 'recoverable',
          notice: formatRefreshErrorNotice(apiError),
        });
      }
    },

    async signOut(notice = null) {
      loginAttempt += 1;
      const version = get().sessionVersion + 1;
      const session = get().session;
      clearScope();
      set({
        ...empty,
        session: null,
        sessionVersion: version,
        status: 'unauthenticated',
        restrictedKind: null,
        notice,
      });
      await persistSession(null);
      if (session) {
        void logoutApi(
          { tokenName: session.tokenName, tokenValue: session.tokenValue },
          { timeout: 3_000 },
        ).catch(() => undefined);
      }
    },

    async handleUnauthorized(version) {
      if (get().sessionVersion !== version || !get().session) return;
      clearScope();
      set({
        ...empty,
        session: null,
        sessionVersion: version + 1,
        status: 'unauthenticated',
        restrictedKind: null,
        notice: '登录状态已失效，请重新登录',
      });
      await persistSession(null);
    },

    async setServerUrl(rawUrl) {
      if (!env.canConfigureServerUrl) {
        return { ok: false, error: '当前环境不支持修改服务器地址' };
      }
      const check = validateApiBaseUrl(rawUrl);
      if (!check.valid) return { ok: false, error: check.error };
      if (get().serverUrl === check.normalized) return { ok: true };
      loginAttempt += 1;
      clearScope();
      setApiBaseUrl(check.normalized);
      set({
        ...empty,
        status: 'unauthenticated',
        restrictedKind: null,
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
