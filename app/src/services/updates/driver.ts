import { Platform } from 'react-native';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as Updates from 'expo-updates';
import { env } from '@/config/env';
import { downloadApkFile, installApkFile } from './apkFile';
import { evaluateApkUpdate, parseApkReleaseMetadata } from './apkRelease';
import type {
  ApkAvailableInfo,
  ApkDownloadProgress,
  RuntimeSnapshot,
  UpdatesDriver,
} from './types';

const APK_CHECK_TIMEOUT_MS = 10_000;

function getInstalledVersionName(): string {
  return Application.nativeApplicationVersion || env.appVersion;
}

function getInstalledVersionCode(): number | null {
  const parsed = Number(Application.nativeBuildVersion);
  if (Number.isInteger(parsed) && parsed > 0) return parsed;
  return env.androidVersionCode;
}

function readConfigRuntimeVersion(): string | null {
  const raw = Constants.expoConfig?.android?.runtimeVersion;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function getRuntimeSnapshot(): RuntimeSnapshot {
  const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
  const isOtaEnabled = Platform.OS !== 'web' && !isDev && Boolean(Updates.isEnabled);
  const isApkCheckEnabled = Platform.OS === 'android' && Boolean(env.apkReleaseMetadataUrl);
  const runtimeVersion =
    Updates.runtimeVersion || Constants.expoRuntimeVersion || readConfigRuntimeVersion();

  return {
    appVersion: getInstalledVersionName(),
    androidVersionCode: getInstalledVersionCode(),
    appEnv: env.appEnv,
    isOtaEnabled,
    isApkCheckEnabled,
    runtimeVersion: runtimeVersion || null,
    updateId: Updates.updateId ?? null,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch,
    createdAt: Updates.createdAt ? Updates.createdAt.getTime() : null,
    isEmergencyLaunch: Updates.isEmergencyLaunch,
    emergencyLaunchReason: Updates.emergencyLaunchReason ?? null,
  };
}

async function checkOtaUpdate(): Promise<{ hasUpdate: boolean }> {
  const result = await Updates.checkForUpdateAsync();
  return {
    hasUpdate: Boolean(result.isAvailable || result.isRollBackToEmbedded),
  };
}

async function fetchOtaUpdate(): Promise<{ downloaded: boolean; updateId?: string }> {
  const result = await Updates.fetchUpdateAsync();
  return {
    downloaded: Boolean(result.isNew || result.isRollBackToEmbedded),
    updateId: result.isNew ? result.manifest?.id : undefined,
  };
}

async function reload(): Promise<void> {
  await Updates.reloadAsync();
}

async function checkApkRelease(): Promise<ApkAvailableInfo | null> {
  if (Platform.OS !== 'android' || !env.apkReleaseMetadataUrl || !env.releaseBaseUrl) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), APK_CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(env.apkReleaseMetadataUrl, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const raw: unknown = await response.json();
    const metadata = parseApkReleaseMetadata(raw);
    if (!metadata) {
      return null;
    }

    const runtime = getRuntimeSnapshot();
    return evaluateApkUpdate(runtime, metadata, {
      allowedOrigin: env.releaseBaseUrl,
      defaultApkUrl: env.apkDefaultDownloadUrl,
      requireHttps: env.appEnv !== 'development',
      manifestUrl: env.apkReleaseMetadataUrl,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function downloadApk(
  apk: ApkAvailableInfo,
  onProgress: (progress: ApkDownloadProgress) => void,
): Promise<{ uri: string }> {
  const uri = await downloadApkFile(apk, onProgress);
  return { uri };
}

async function installApk(uri: string): Promise<void> {
  await installApkFile(uri);
}

async function openExternalUrl(url: string): Promise<void> {
  const parsed = new URL(url);
  if (env.appEnv === 'development') {
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('不支持的下载链接协议');
    }
  } else if (parsed.protocol !== 'https:') {
    throw new Error('安装包链接必须使用 HTTPS');
  }
  await Linking.openURL(parsed.toString());
}

export const expoUpdatesDriver: UpdatesDriver = {
  getRuntimeSnapshot,
  checkOtaUpdate,
  fetchOtaUpdate,
  reload,
  checkApkRelease,
  downloadApk,
  installApk,
  openExternalUrl,
};
