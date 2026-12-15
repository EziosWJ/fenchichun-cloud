import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { toast } from '@/components/feedback';
import type {
  ApkAvailableInfo,
  ApkUpdatePhase,
  UpdateStatus,
} from '@/services/updates';
import { useUpdateStore } from '@/stores/updates';
import { AppUpdateDialog } from './AppUpdateDialog';

const CHECK_INTERVAL_MS = 30 * 60 * 1000;

interface ApkDialogState {
  phase: ApkUpdatePhase;
  apk: ApkAvailableInfo;
  progress: number;
  error: string;
}

function toDialogState(status: UpdateStatus): ApkDialogState | null {
  switch (status.phase) {
    case 'apk-available':
      return { phase: 'available', apk: status.apk, progress: 0, error: '' };
    case 'apk-downloading':
      return { phase: 'downloading', apk: status.apk, progress: status.progress, error: '' };
    case 'apk-ready':
      return { phase: 'ready', apk: status.apk, progress: 1, error: '' };
    case 'apk-error':
      return { phase: 'error', apk: status.apk, progress: 0, error: status.message };
    default:
      return null;
  }
}

export function AppUpdateGate({ children }: { children: React.ReactNode }) {
  const runtime = useUpdateStore((s) => s.runtime);
  const status = useUpdateStore((s) => s.status);
  const checkApkSilently = useUpdateStore((s) => s.checkApkSilently);
  const downloadApkUpdate = useUpdateStore((s) => s.downloadApkUpdate);
  const installApkUpdate = useUpdateStore((s) => s.installApkUpdate);
  const openApkDownload = useUpdateStore((s) => s.openApkDownload);
  const [dismissedVersion, setDismissedVersion] = useState('');
  const lastCheckRef = useRef(0);

  useEffect(() => {
    if (Platform.OS !== 'android' || __DEV__) return;
    const run = (force: boolean) => {
      lastCheckRef.current = Date.now();
      void checkApkSilently(force);
    };
    const timer = setTimeout(() => run(false), 0);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - lastCheckRef.current >= CHECK_INTERVAL_MS) {
        run(true);
      }
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [checkApkSilently]);

  const update = toDialogState(status);
  const visible =
    Boolean(update) &&
    (update?.phase === 'downloading' || dismissedVersion !== update?.apk.version);

  const handleDismiss = useCallback(() => {
    if (!update || update.phase === 'downloading') return;
    setDismissedVersion(update.apk.version);
  }, [update]);

  const handleBrowserDownload = useCallback(() => {
    void openApkDownload().then((ok) => {
      if (!ok) toast.error('无法打开下载链接');
    });
  }, [openApkDownload]);

  return (
    <>
      {children}
      {update && visible ? (
        <AppUpdateDialog
          visible
          apk={update.apk}
          phase={update.phase}
          progress={update.progress}
          error={update.error}
          currentVersionName={runtime.appVersion}
          currentVersionCode={runtime.androidVersionCode}
          onUpdate={() => void downloadApkUpdate()}
          onInstall={() => void installApkUpdate()}
          onRetry={() => void downloadApkUpdate()}
          onDismiss={handleDismiss}
          onBrowserDownload={handleBrowserDownload}
        />
      ) : null}
    </>
  );
}
