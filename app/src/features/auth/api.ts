import { get, post, put } from '@/services/api';
import type {
  ChangePasswordInput,
  CurrentUser,
  CurrentUserMenu,
  LoginInput,
  LoginResult,
} from './types';

export function loginApi(input: LoginInput): Promise<LoginResult> {
  return post<LoginResult>('/auth/login', input);
}

export function logoutApi(): Promise<void> {
  return post<void>('/auth/logout');
}

export function fetchCurrentUserApi(): Promise<CurrentUser> {
  return get<CurrentUser>('/auth/me');
}

export function fetchCurrentUserMenusApi(): Promise<CurrentUserMenu[]> {
  return get<CurrentUserMenu[]>('/auth/menus');
}

export function fetchCurrentUserPermissionsApi(): Promise<string[]> {
  return get<string[]>('/auth/permissions');
}

/** 修改当前登录账号密码；成功后旧会话失效。 */
export function changePasswordApi(input: ChangePasswordInput): Promise<void> {
  return put<void>('/system/user/me/password', input, { idempotencyKey: true });
}
