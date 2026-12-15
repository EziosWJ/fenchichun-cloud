import { create } from 'zustand';
import { logger } from '@/services/logger';
import {
  expoUpdatesDriver,
  type NativeUpdateSnapshot,
  type RuntimeSnapshot,
  type UpdatesDriver,
  type UpdateStatus,
} from '@/services/updates';

export interface UpdateStoreState {
  runtime: RuntimeSnapshot;
  status: UpdateStatus;
  syncNativeSnapshot: (snapshot: NativeUpdateSnapshot) => void;
  checkApkSilently: () => Promise<void>;
  checkAndDownload: () => Promise<void>;
  applyUpdate: () => Promise<void>;
  openApkDownload: () => Promise<boolean>;
  _resetForTest: (driver?: UpdatesDriver) => void;
}

let activeDriver: UpdatesDriver = expoUpdatesDriver;
let manualCheckInFlight = false;
let apkSilentChecked = false;
let lastLoggedNativeError = '';

function initialStatusFor(runtime: RuntimeSnapshot): UpdateStatus {
  return runtime.isOtaEnabled || runtime.isApkCheckEnabled
    ? { phase: 'idle' }
    : { phase: 'unavailable' };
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
    if (current.phase === 'restarting' || current.phase === 'apk-available') {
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

  async checkApkSilently() {
    const { runtime, status } = get();
    if (
      !runtime.isApkCheckEnabled ||
      apkSilentChecked ||
      manualCheckInFlight ||
      status.phase === 'restarting'
    ) {
      return;
    }
    apkSilentChecked = true;
    try {
      const apk = await activeDriver.checkApkRelease();
      if (apk && !manualCheckInFlight && get().status.phase !== 'restarting') {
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
      current.phase === 'restarting'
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

  async openApkDownload() {
    const current = get().status;
    if (current.phase !== 'apk-available') return false;
    try {
      await activeDriver.openExternalUrl(current.apk.downloadUrl);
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
    lastLoggedNativeError = '';
    const nextRuntime = activeDriver.getRuntimeSnapshot();
    set({
      runtime: nextRuntime,
      status: initialStatusFor(nextRuntime),
    });
  },
}));
