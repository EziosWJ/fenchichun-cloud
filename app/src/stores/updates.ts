import { create } from 'zustand';
import { logger } from '@/services/logger';
import {
  expoUpdatesDriver,
  type ApkAvailableInfo,
  type NativeUpdateSnapshot,
  type RuntimeSnapshot,
  type UpdatesDriver,
  type UpdateStatus,
} from '@/services/updates';

export interface HotUpdateResult {
  ok: boolean;
  message: string;
}

export interface UpdateStoreState {
  runtime: RuntimeSnapshot;
  status: UpdateStatus;
  syncNativeSnapshot: (snapshot: NativeUpdateSnapshot) => void;
  checkApkSilently: (force?: boolean) => Promise<void>;
  checkAndDownload: () => Promise<void>;
  refreshHotUpdate: () => Promise<HotUpdateResult>;
  applyUpdate: () => Promise<void>;
  downloadApkUpdate: () => Promise<void>;
  installApkUpdate: () => Promise<void>;
  openApkDownload: () => Promise<boolean>;
  _resetForTest: (driver?: UpdatesDriver) => void;
}

let activeDriver: UpdatesDriver = expoUpdatesDriver;
let manualCheckInFlight = false;
let apkSilentChecked = false;
let apkDownloadInFlight = false;
let lastLoggedNativeError = '';

function initialStatusFor(runtime: RuntimeSnapshot): UpdateStatus {
  return runtime.isOtaEnabled || runtime.isApkCheckEnabled
    ? { phase: 'idle' }
    : { phase: 'unavailable' };
}

function isApkStatus(status: UpdateStatus): boolean {
  return (
    status.phase === 'apk-available' ||
    status.phase === 'apk-downloading' ||
    status.phase === 'apk-ready' ||
    status.phase === 'apk-error'
  );
}

function apkOfStatus(status: UpdateStatus): ApkAvailableInfo | null {
  switch (status.phase) {
    case 'apk-available':
    case 'apk-downloading':
    case 'apk-ready':
    case 'apk-error':
      return status.apk;
    default:
      return null;
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toUserErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'AbortError' || /timeout|timed out|abort/i.test(error.message)) {
      return '检查更新超时，请稍后重试';
    }
    if (/network|fetch|offline|connect/i.test(error.message)) {
      return '网络连接失败，请检查网络后重试';
    }
  }
  return '检查更新失败，请稍后重试';
}

function toApkDownloadMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return '安装包下载失败，请稍后重试';
}

function logNativeErrorOnce(snapshot: NativeUpdateSnapshot): void {
  const err = snapshot.downloadError ?? snapshot.checkError;
  if (!err) return;
  const kind = snapshot.downloadError ? 'download' : 'check';
  const signature = `${kind}:${err.message}`;
  if (signature === lastLoggedNativeError) return;
  lastLoggedNativeError = signature;
  logger.warn('updates.native', `Silent native ${kind} failed`, {
    context: { error: err.message },
  });
}

const initialRuntime = activeDriver.getRuntimeSnapshot();

export const useUpdateStore = create<UpdateStoreState>((set, get) => ({
  runtime: initialRuntime,
  status: initialStatusFor(initialRuntime),

  syncNativeSnapshot(snapshot) {
    if (!get().runtime.isOtaEnabled) return;
    logNativeErrorOnce(snapshot);

    const current = get().status;
    if (current.phase === 'restarting' || isApkStatus(current)) {
      return;
    }

    if (manualCheckInFlight) {
      if (current.phase === 'downloading' && snapshot.isDownloading) {
        set({
          status: {
            phase: 'downloading',
            progress: snapshot.downloadProgress,
          },
        });
      }
      return;
    }

    if (snapshot.isUpdatePending) {
      set({
        status: {
          phase: 'ready',
          downloadedUpdateId: snapshot.downloadedUpdateId,
        },
      });
      return;
    }

    if (snapshot.isDownloading) {
      set({
        status: {
          phase: 'downloading',
          progress: snapshot.downloadProgress,
        },
      });
      return;
    }

    if (snapshot.isStartupProcedureRunning || snapshot.isChecking) {
      if (current.phase === 'idle' || current.phase === 'up-to-date' || current.phase === 'error') {
        set({ status: { phase: 'checking' } });
      }
      return;
    }

    if (current.phase === 'checking') {
      set({ status: { phase: 'idle' } });
    }
  },

  async checkApkSilently(force = false) {
    const { runtime, status } = get();
    if (!runtime.isApkCheckEnabled || manualCheckInFlight || status.phase === 'restarting') {
      return;
    }
    if (!force && apkSilentChecked) {
      return;
    }
    if (
      status.phase === 'checking' ||
      status.phase === 'downloading' ||
      status.phase === 'ready' ||
      status.phase === 'apk-downloading' ||
      status.phase === 'apk-ready'
    ) {
      return;
    }
    apkSilentChecked = true;
    try {
      const apk = await activeDriver.checkApkRelease();
      const latest = get().status;
      if (
        apk &&
        !manualCheckInFlight &&
        latest.phase !== 'restarting' &&
        latest.phase !== 'checking' &&
        latest.phase !== 'downloading' &&
        latest.phase !== 'ready' &&
        latest.phase !== 'apk-downloading' &&
        latest.phase !== 'apk-ready'
      ) {
        logger.info('updates.apk', 'Silent APK update found', {
          context: { version: apk.version, versionCode: apk.versionCode },
        });
        set({ status: { phase: 'apk-available', apk } });
      }
    } catch (error) {
      logger.warn('updates.apk', 'Silent APK check failed', {
        context: { error: getErrorMessage(error) },
      });
    }
  },

  async checkAndDownload() {
    const current = get().status;
    if (
      manualCheckInFlight ||
      current.phase === 'unavailable' ||
      current.phase === 'checking' ||
      current.phase === 'downloading' ||
      current.phase === 'restarting' ||
      current.phase === 'apk-downloading' ||
      current.phase === 'apk-ready'
    ) {
      return;
    }

    const prevReady = current.phase === 'ready' ? current : null;
    const { runtime } = get();
    manualCheckInFlight = true;
    set({ status: { phase: 'checking' } });

    try {
      let apkError: unknown = null;
      if (runtime.isApkCheckEnabled) {
        try {
          const apk = await activeDriver.checkApkRelease();
          if (apk) {
            logger.info('updates.apk', 'Manual APK update found', {
              context: { version: apk.version, versionCode: apk.versionCode },
            });
            set({ status: { phase: 'apk-available', apk } });
            return;
          }
        } catch (error) {
          apkError = error;
          logger.warn('updates.apk', 'Manual APK check failed', {
            context: { error: getErrorMessage(error) },
          });
        }
      }

      if (runtime.isOtaEnabled) {
        if (prevReady) {
          set({ status: prevReady });
          return;
        }
        const checkResult = await activeDriver.checkOtaUpdate();
        if (checkResult.hasUpdate) {
          set({ status: { phase: 'downloading' } });
          const fetched = await activeDriver.fetchOtaUpdate();
          if (fetched.downloaded) {
            logger.info('updates.ota', 'OTA update downloaded', {
              context: { updateId: fetched.updateId },
            });
            set({
              status: {
                phase: 'ready',
                downloadedUpdateId: fetched.updateId,
              },
            });
            return;
          }
          set({ status: { phase: 'up-to-date', checkedAt: Date.now() } });
          return;
        }

        if (apkError) {
          set({ status: { phase: 'error', message: toUserErrorMessage(apkError) } });
        } else {
          set({ status: { phase: 'up-to-date', checkedAt: Date.now() } });
        }
        return;
      }

      if (apkError) {
        set({ status: { phase: 'error', message: toUserErrorMessage(apkError) } });
      } else {
        set({ status: { phase: 'up-to-date', checkedAt: Date.now() } });
      }
    } catch (error) {
      logger.warn('updates.check', 'Manual update check failed', {
        context: { error: getErrorMessage(error) },
      });
      set({ status: { phase: 'error', message: toUserErrorMessage(error) } });
    } finally {
      manualCheckInFlight = false;
    }
  },

  async refreshHotUpdate() {
    const previousStatus = get().status;
    const { runtime } = get();
    if (!runtime.isOtaEnabled) {
      return { ok: false, message: '当前版本不支持刷新热更资源' };
    }
    if (
      manualCheckInFlight ||
      previousStatus.phase === 'checking' ||
      previousStatus.phase === 'downloading' ||
      previousStatus.phase === 'restarting' ||
      previousStatus.phase === 'apk-downloading' ||
      previousStatus.phase === 'apk-ready'
    ) {
      return { ok: false, message: '正在处理更新，请稍候' };
    }

    manualCheckInFlight = true;
    set({ status: { phase: 'checking' } });
    try {
      let message = '热更资源已是最新，正在重新加载…';
      if (previousStatus.phase === 'ready') {
        message = '热更资源已更新，正在重新加载…';
      } else {
        const checkResult = await activeDriver.checkOtaUpdate();
        if (checkResult.hasUpdate) {
          set({ status: { phase: 'downloading' } });
          const fetched = await activeDriver.fetchOtaUpdate();
          if (fetched.downloaded) {
            logger.info('updates.ota', 'OTA update downloaded', {
              context: { updateId: fetched.updateId },
            });
            message = '热更资源已更新，正在重新加载…';
          }
        }
      }
      set({ status: { phase: 'restarting' } });
      await activeDriver.reload();
      return { ok: true, message };
    } catch (error) {
      logger.warn('updates.ota', 'Hot update refresh failed', {
        context: { error: getErrorMessage(error) },
      });
      set({ status: previousStatus });
      const detail = getErrorMessage(error) || '请稍后重试';
      return { ok: false, message: `刷新失败：${detail}` };
    } finally {
      manualCheckInFlight = false;
    }
  },

  async applyUpdate() {
    if (get().status.phase !== 'ready') return;
    set({ status: { phase: 'restarting' } });
    logger.info('updates.reload', 'Applying downloaded OTA update');
    try {
      await activeDriver.reload();
    } catch (error) {
      logger.error('updates.reload', 'Failed to reload for OTA update', {
        context: { error: getErrorMessage(error) },
      });
      set({
        status: {
          phase: 'error',
          message: '重启失败，请完全关闭应用后重新打开',
        },
      });
    }
  },

  async downloadApkUpdate() {
    const current = get().status;
    if (current.phase !== 'apk-available' && current.phase !== 'apk-error') return;
    if (apkDownloadInFlight) return;
    const apk = current.apk;
    apkDownloadInFlight = true;
    set({ status: { phase: 'apk-downloading', apk, progress: 0 } });
    try {
      const { uri } = await activeDriver.downloadApk(apk, (progress) => {
        const latest = get().status;
        if (latest.phase === 'apk-downloading' && latest.apk.version === apk.version) {
          set({
            status: {
              phase: 'apk-downloading',
              apk,
              progress: progress.ratio,
            },
          });
        }
      });
      logger.info('updates.apk', 'APK downloaded', {
        context: { version: apk.version },
      });
      set({ status: { phase: 'apk-ready', apk, apkUri: uri } });
    } catch (error) {
      logger.warn('updates.apk', 'APK download failed', {
        context: { error: getErrorMessage(error) },
      });
      set({
        status: {
          phase: 'apk-error',
          apk,
          message: toApkDownloadMessage(error),
        },
      });
    } finally {
      apkDownloadInFlight = false;
    }
  },

  async installApkUpdate() {
    const current = get().status;
    if (current.phase !== 'apk-ready') return;
    try {
      await activeDriver.installApk(current.apkUri);
    } catch (error) {
      logger.warn('updates.apk', 'Failed to launch APK installer', {
        context: { error: getErrorMessage(error) },
      });
      set({
        status: {
          phase: 'apk-error',
          apk: current.apk,
          message: '无法打开系统安装器，请确认已允许本应用安装未知应用',
        },
      });
    }
  },

  async openApkDownload() {
    const apk = apkOfStatus(get().status);
    if (!apk) return false;
    try {
      await activeDriver.openExternalUrl(apk.downloadUrl);
      return true;
    } catch (error) {
      logger.error('updates.apk', 'Failed to open APK download URL', {
        context: { error: getErrorMessage(error) },
      });
      return false;
    }
  },

  _resetForTest(customDriver) {
    activeDriver = customDriver ?? expoUpdatesDriver;
    manualCheckInFlight = false;
    apkSilentChecked = false;
    apkDownloadInFlight = false;
    lastLoggedNativeError = '';
    const nextRuntime = activeDriver.getRuntimeSnapshot();
    set({
      runtime: nextRuntime,
      status: initialStatusFor(nextRuntime),
    });
  },
}));
