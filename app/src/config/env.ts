import Constants from 'expo-constants';
import { Platform } from 'react-native';

export type AppEnvironment = 'development' | 'staging' | 'production';

export const API_PREFIX = '/api/v1';

const DEFAULT_DEV_BASE_URL = 'http://127.0.0.1:8100';
export const DEFAULT_ONLINE_API_BASE_URL = 'https://fcc.admin.ezio.wang';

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

function readWebOrigin(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  const origin = window.location?.origin;
  if (!origin || origin === 'null') {
    return '';
  }
  return normalizeBaseUrl(origin);
}

export function resolveDefaultApiBaseUrl(
  rawUrl: string | undefined,
  appEnv: AppEnvironment,
  options?: { platformOS?: string; webOrigin?: string },
): string {
  const trimmed = (rawUrl ?? '').trim();
  if (trimmed) {
    return normalizeBaseUrl(trimmed);
  }
  if (appEnv === 'development') {
    return DEFAULT_DEV_BASE_URL;
  }
  const platformOS = options?.platformOS ?? Platform.OS;
  if (platformOS === 'web') {
    const origin = normalizeBaseUrl(options?.webOrigin ?? readWebOrigin());
    if (origin) {
      return origin;
    }
  }
  return DEFAULT_ONLINE_API_BASE_URL;
}

export function canConfigureServerUrlFor(
  appEnv: AppEnvironment,
  platformOS: string = Platform.OS,
): boolean {
  return platformOS !== 'web' || appEnv === 'development';
}

function readDefaultBaseUrl(appEnv: AppEnvironment): string {
  const raw =
    process.env.EXPO_PUBLIC_API_BASE_URL ??
    (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ??
    '';
  return resolveDefaultApiBaseUrl(raw, appEnv);
}

export function normalizeReleaseBaseUrl(
  rawUrl: string,
  appEnv: AppEnvironment = readAppEnv(),
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }
  if (parsed.pathname !== '/' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    return '';
  }
  if (appEnv === 'development') {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
  } else if (parsed.protocol !== 'https:') {
    return '';
  }
  return parsed.origin;
}

function readReleaseBaseUrl(appEnv: AppEnvironment): string {
  const raw =
    process.env.EXPO_PUBLIC_RELEASE_BASE_URL ??
    (Constants.expoConfig?.extra?.releaseBaseUrl as string | undefined) ??
    '';
  return normalizeReleaseBaseUrl(raw, appEnv);
}

function readAndroidVersionCode(): number | null {
  const raw =
    Constants.platform?.android?.versionCode ??
    Constants.expoConfig?.android?.versionCode ??
    null;
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0 ? raw : null;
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

const appEnv = readAppEnv();
const appSlug = Constants.expoConfig?.slug ?? 'fenchichun';
const releaseBaseUrl = readReleaseBaseUrl(appEnv);

export const env = {
  appEnv,
  appSlug,
  defaultApiBaseUrl: readDefaultBaseUrl(appEnv),
  canConfigureServerUrl: canConfigureServerUrlFor(appEnv),
  appVersion: Constants.expoConfig?.version ?? '0.1.0',
  androidVersionCode: readAndroidVersionCode(),
  releaseBaseUrl,
  apkReleaseMetadataUrl: releaseBaseUrl ? `${releaseBaseUrl}/releases/${appSlug}/latest.json` : '',
  apkDefaultDownloadUrl: releaseBaseUrl ? `${releaseBaseUrl}/releases/${appSlug}/latest.apk` : '',
};
