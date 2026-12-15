import { useEffect } from 'react';
import * as Updates from 'expo-updates';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useUpdateStore } from '@/stores/updates';

export function useUpdatesBridge() {
  const updates = Updates.useUpdates();
  const { isOffline } = useNetworkStatus();

  useEffect(() => {
    useUpdateStore.getState().syncNativeSnapshot({
      isStartupProcedureRunning: updates.isStartupProcedureRunning,
      isChecking: updates.isChecking,
      isDownloading: updates.isDownloading,
      isUpdatePending: updates.isUpdatePending,
      downloadProgress: updates.downloadProgress,
      downloadedUpdateId: updates.downloadedUpdate?.updateId,
      checkError: updates.checkError,
      downloadError: updates.downloadError,
    });
  }, [
    updates.isStartupProcedureRunning,
    updates.isChecking,
    updates.isDownloading,
    updates.isUpdatePending,
    updates.downloadProgress,
    updates.downloadedUpdate?.updateId,
    updates.checkError,
    updates.downloadError,
  ]);

  useEffect(() => {
    if (!isOffline) {
      void useUpdateStore.getState().checkApkSilently();
    }
  }, [isOffline]);
}
