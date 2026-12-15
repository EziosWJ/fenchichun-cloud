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
  sizeBytes?: number;
  notes?: string;
}

export type UpdateStatus =
  | { phase: 'unavailable' }
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'downloading'; progress?: number }
  | { phase: 'up-to-date'; checkedAt: number }
  | { phase: 'ready'; downloadedUpdateId?: string }
  | { phase: 'apk-available'; apk: ApkAvailableInfo }
  | { phase: 'restarting' }
  | { phase: 'error'; message: string };

export interface UpdatesDriver {
  getRuntimeSnapshot(): RuntimeSnapshot;
  checkOtaUpdate(): Promise<{ hasUpdate: boolean }>;
  fetchOtaUpdate(): Promise<{ downloaded: boolean; updateId?: string }>;
  reload(): Promise<void>;
  checkApkRelease(): Promise<ApkAvailableInfo | null>;
  openExternalUrl(url: string): Promise<void>;
}
