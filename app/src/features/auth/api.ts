import { get, post, put, type ApiRequestConfig } from '@/services/api';
import type {
  ChangePasswordInput,
  CurrentUser,
  CurrentUserMenu,
  LoginInput,
  LoginResult,
} from './types';

export function loginApi(input: LoginInput): Promise<LoginResult> {
  return post<LoginResult>('/auth/login', input, { skipAuth: true });
}

export function logoutApi(
  token?: { tokenName?: string; tokenValue: string },
  config?: ApiRequestConfig,
): Promise<void> {
  const headers = token?.tokenValue
    ? {
        [token.tokenName || 'Authorization']: /^Bearer\s/i.test(token.tokenValue)
          ? token.tokenValue
          : `Bearer ${token.tokenValue}`,
      }
    : undefined;
  return post<void>('/auth/logout', undefined, {
    ...config,
    ...(headers ? { headers, skipAuth: true } : {}),
    skipScopeAbort: true,
  });
}

export function fetchCurrentUserApi(config?: ApiRequestConfig): Promise<CurrentUser> {
  return get<CurrentUser>('/auth/me', undefined, config);
}

export function fetchCurrentUserMenusApi(config?: ApiRequestConfig): Promise<CurrentUserMenu[]> {
  return get<CurrentUserMenu[]>('/auth/menus', undefined, config);
}

export function fetchCurrentUserPermissionsApi(config?: ApiRequestConfig): Promise<string[]> {
  return get<string[]>('/auth/permissions', undefined, config);
}

/** 修改当前登录账号密码；成功后旧会话失效。 */
export function changePasswordApi(input: ChangePasswordInput): Promise<void> {
  return put<void>('/system/user/me/password', input, { idempotencyKey: true });
}
