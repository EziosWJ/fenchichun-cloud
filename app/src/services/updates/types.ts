import type { AppEnvironment } from '@/config/env';

export interface RuntimeSnapshot {
  appVersion: string;
  androidVersionCode: number | null;
  appEnv: AppEnvironment;
  isOtaEnabled: boolean;
  isApkCheckEnabled: boolean;
  runtimeVersion: string | null;
  updateId: string | null;
  isEmbeddedLaunch: boolean;
  createdAt: number | null;
  isEmergencyLaunch: boolean;
  emergencyLaunchReason: string | null;
}

export interface NativeUpdateSnapshot {
  isStartupProcedureRunning: boolean;
  isChecking: boolean;
  isDownloading: boolean;
  isUpdatePending: boolean;
  downloadProgress?: number;
  downloadedUpdateId?: string;
  checkError?: Error;
  downloadError?: Error;
}

export interface ApkReleaseMetadata {
  version: string;
  versionCode?: number;
  runtimeVersion?: string;
  apkUrl?: string;
  filename?: string;
  sha256?: string;
  md5?: string;
  size?: number;
  timestamp?: string;
  commit?: string;
  notes?: string;
}

export interface ApkAvailableInfo {
  version: string;
  versionCode?: number;
  runtimeVersion?: string;
  downloadUrl: string;
  filename?: string;
  sha256?: string;
  md5?: string;
  sizeBytes?: number;
  publishedAt?: string;
  notes?: string;
}

export interface ApkDownloadProgress {
  written: number;
  total: number;
  ratio: number;
}

export type UpdateStatus =
  | { phase: 'unavailable' }
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'downloading'; progress?: number }
  | { phase: 'up-to-date'; checkedAt: number }
  | { phase: 'ready'; downloadedUpdateId?: string }
  | { phase: 'apk-available'; apk: ApkAvailableInfo }
  | { phase: 'apk-downloading'; apk: ApkAvailableInfo; progress: number }
  | { phase: 'apk-ready'; apk: ApkAvailableInfo; apkUri: string }
  | { phase: 'apk-error'; apk: ApkAvailableInfo; message: string }
  | { phase: 'restarting' }
  | { phase: 'error'; message: string };

export type ApkUpdateStatus = Extract<
  UpdateStatus,
  { phase: 'apk-available' | 'apk-downloading' | 'apk-ready' | 'apk-error' }
>;

export type ApkUpdatePhase = 'available' | 'downloading' | 'ready' | 'error';

export interface UpdatesDriver {
  getRuntimeSnapshot(): RuntimeSnapshot;
  checkOtaUpdate(): Promise<{ hasUpdate: boolean }>;
  fetchOtaUpdate(): Promise<{ downloaded: boolean; updateId?: string }>;
  reload(): Promise<void>;
  checkApkRelease(): Promise<ApkAvailableInfo | null>;
  downloadApk(
    apk: ApkAvailableInfo,
    onProgress: (progress: ApkDownloadProgress) => void,
  ): Promise<{ uri: string }>;
  installApk(uri: string): Promise<void>;
  openExternalUrl(url: string): Promise<void>;
}
