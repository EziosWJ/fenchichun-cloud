import { get, post } from '@/services/api';
import type { CurrentUser, CurrentUserMenu, LoginInput, LoginResult } from './types';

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
