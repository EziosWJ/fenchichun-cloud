import type { AppEnvironment } from '@/config/env';
import type { ApkAvailableInfo, ApkReleaseMetadata, RuntimeSnapshot } from './types';

export interface ParsedRuntimeVersion {
  appEnv: AppEnvironment;
  android: number;
}

export interface ApkUrlPolicy {
  allowedOrigin: string;
  defaultApkUrl: string;
  requireHttps: boolean;
}

const RUNTIME_VERSION_PATTERN = /^(development|staging|production)-android-([1-9]\d*)$/;
const SEMVER_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)$/;

export function parseRuntimeVersion(rv: string | null | undefined): ParsedRuntimeVersion | null {
  if (!rv) return null;
  const match = RUNTIME_VERSION_PATTERN.exec(rv.trim());
  if (!match) return null;
  const android = Number(match[2]);
  if (!Number.isSafeInteger(android) || android < 1) return null;
  return {
    appEnv: match[1] as AppEnvironment,
    android,
  };
}

export function compareSemver(a: string, b: string): number | null {
  const ma = SEMVER_PATTERN.exec(a.trim());
  const mb = SEMVER_PATTERN.exec(b.trim());
  if (!ma || !mb) return null;
  for (let i = 1; i <= 3; i++) {
    const na = Number(ma[i]);
    const nb = Number(mb[i]);
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function isAllowedUrl(candidate: string, allowedOrigin: string, requireHttps: boolean): string | null {
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (requireHttps) {
    if (parsed.protocol !== 'https:') return null;
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  if (parsed.username || parsed.password) return null;
  if (parsed.origin !== allowedOrigin) return null;
  return parsed.toString();
}

export function resolveSafeApkUrl(
  remoteApkUrl: string | undefined,
  defaultApkUrl: string,
  allowedOrigin: string,
  requireHttps: boolean,
): string | null {
  if (remoteApkUrl !== undefined && remoteApkUrl.trim() !== '') {
    return isAllowedUrl(remoteApkUrl.trim(), allowedOrigin, requireHttps);
  }
  return isAllowedUrl(defaultApkUrl, allowedOrigin, requireHttps);
}

export function parseApkReleaseMetadata(raw: unknown): ApkReleaseMetadata | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.version !== 'string' || record.version.trim() === '') return null;

  if (
    record.versionCode !== undefined &&
    (typeof record.versionCode !== 'number' ||
      !Number.isSafeInteger(record.versionCode) ||
      record.versionCode < 1)
  ) {
    return null;
  }

  for (const field of ['runtimeVersion', 'apkUrl', 'timestamp', 'commit', 'notes'] as const) {
    if (record[field] !== undefined && typeof record[field] !== 'string') {
      return null;
    }
  }

  if (
    record.size !== undefined &&
    (typeof record.size !== 'number' || !Number.isFinite(record.size) || record.size < 0)
  ) {
    return null;
  }

  return {
    version: record.version.trim(),
    ...(record.versionCode !== undefined ? { versionCode: record.versionCode as number } : {}),
    ...(record.runtimeVersion !== undefined
      ? { runtimeVersion: (record.runtimeVersion as string).trim() }
      : {}),
    ...(record.apkUrl !== undefined ? { apkUrl: (record.apkUrl as string).trim() } : {}),
    ...(record.size !== undefined ? { size: record.size as number } : {}),
    ...(record.timestamp !== undefined ? { timestamp: record.timestamp as string } : {}),
    ...(record.commit !== undefined ? { commit: record.commit as string } : {}),
    ...(record.notes !== undefined ? { notes: record.notes as string } : {}),
  };
}

export function evaluateApkUpdate(
  local: Pick<RuntimeSnapshot, 'appEnv' | 'appVersion' | 'androidVersionCode' | 'runtimeVersion'>,
  remote: ApkReleaseMetadata,
  urlPolicy: ApkUrlPolicy,
): ApkAvailableInfo | null {
  const parsedRemote = remote.runtimeVersion !== undefined ? parseRuntimeVersion(remote.runtimeVersion) : null;
  if (remote.runtimeVersion !== undefined) {
    if (!parsedRemote || parsedRemote.appEnv !== local.appEnv) {
      return null;
    }
  }

  const downloadUrl = resolveSafeApkUrl(
    remote.apkUrl,
    urlPolicy.defaultApkUrl,
    urlPolicy.allowedOrigin,
    urlPolicy.requireHttps,
  );
  if (!downloadUrl) return null;

  const info: ApkAvailableInfo = {
    version: remote.version,
    ...(remote.versionCode !== undefined ? { versionCode: remote.versionCode } : {}),
    ...(remote.runtimeVersion !== undefined ? { runtimeVersion: remote.runtimeVersion } : {}),
    downloadUrl,
    ...(remote.size !== undefined ? { sizeBytes: remote.size } : {}),
    ...(remote.notes?.trim() ? { notes: remote.notes.trim() } : {}),
  };

  const parsedLocal = parseRuntimeVersion(local.runtimeVersion);
  if (parsedRemote && parsedLocal) {
    if (parsedRemote.android > parsedLocal.android) return info;
    if (parsedRemote.android < parsedLocal.android) return null;
  }

  if (remote.versionCode !== undefined && local.androidVersionCode !== null) {
    return remote.versionCode > local.androidVersionCode ? info : null;
  }

  if (remote.versionCode === undefined && remote.runtimeVersion === undefined) {
    return compareSemver(remote.version, local.appVersion) === 1 ? info : null;
  }

  return null;
}

export function formatApkSize(sizeBytes?: number): string | null {
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return null;
  }
  const mb = 1024 * 1024;
  if (sizeBytes < mb) {
    return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  }
  return `${(sizeBytes / mb).toFixed(1)} MB`;
}

export function formatRuntimeDiagnostic(runtime: RuntimeSnapshot): string {
  if (!runtime.isOtaEnabled && !runtime.runtimeVersion) {
    return '未启用 OTA';
  }
  const parts: string[] = [];
  if (runtime.runtimeVersion) {
    parts.push(runtime.runtimeVersion);
  }
  if (runtime.updateId) {
    parts.push(runtime.updateId.slice(0, 8));
  } else if (runtime.isOtaEnabled) {
    parts.push('内置版本');
  }
  if (runtime.isEmergencyLaunch) {
    parts.push('异常回退');
  }
  return parts.join(' · ') || '未启用 OTA';
}
