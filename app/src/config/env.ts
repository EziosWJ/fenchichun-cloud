import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { isDriverWeb } from './deploy';

export type AppEnvironment = 'development' | 'staging' | 'production';

export const API_PREFIX = '/api/v1';

const DEFAULT_DEV_BASE_URL = 'http://127.0.0.1:8100';

function readAppEnv(): AppEnvironment {
  const raw =
    process.env.EXPO_PUBLIC_APP_ENV ??
    (Constants.expoConfig?.extra?.appEnv as string | undefined) ??
    'development';
  if (raw === 'production' || raw === 'staging' || raw === 'development') {
    return raw;
  }
  return 'development';
}

function readDefaultBaseUrl(): string {
  const raw =
    process.env.EXPO_PUBLIC_API_BASE_URL ??
    (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ??
    '';
  const trimmed = raw.trim();
  if (trimmed) {
    return normalizeBaseUrl(trimmed);
  }

  // 司机 Web 端默认同源：本地代理、独立域名和 Caddy 反代都走当前域名下的 /api。
  if (isDriverWeb && Platform.OS === 'web' && typeof window !== 'undefined') {
    return normalizeBaseUrl(window.location.origin);
  }

  return DEFAULT_DEV_BASE_URL;
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function validateApiBaseUrl(
  rawUrl: string,
  appEnv: AppEnvironment = env.appEnv,
): { valid: boolean; normalized: string; error?: string } {
  const normalized = normalizeBaseUrl(rawUrl);
  if (!normalized) {
    return { valid: false, normalized, error: '请输入后端服务器地址' };
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { valid: false, normalized, error: '服务器地址格式不正确，需包含协议（如 http:// 或 https://）' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, normalized, error: '仅支持 http:// 或 https:// 协议' };
  }

  if (appEnv === 'production' && parsed.protocol !== 'https:') {
    return { valid: false, normalized, error: '生产环境必须使用 HTTPS 协议地址' };
  }

  return { valid: true, normalized };
}

export function buildApiPrefixUrl(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl)}${API_PREFIX}`;
}

export const env = {
  appEnv: readAppEnv(),
  defaultApiBaseUrl: readDefaultBaseUrl(),
  appVersion: Constants.expoConfig?.version ?? '0.1.0',
};
