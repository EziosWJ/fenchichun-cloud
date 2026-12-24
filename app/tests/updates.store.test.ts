import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ApkAvailableInfo,
  ApkDownloadProgress,
  RuntimeSnapshot,
  UpdatesDriver,
} from '@/services/updates';
import { useUpdateStore } from '@/stores/updates';

const loggerMock = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  fatal: vi.fn(),
  readRecent: vi.fn(),
  clearAll: vi.fn(),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '0.1.0', slug: 'fenchichun', extra: {} } },
}));

vi.mock('expo-linking', () => ({
  openURL: vi.fn(),
}));

vi.mock('expo-application', () => ({
  nativeApplicationVersion: '0.1.0',
  nativeBuildVersion: '3',
}));

vi.mock('expo-updates', () => ({
  isEnabled: false,
  updateId: null,
  runtimeVersion: null,
  isEmbeddedLaunch: true,
  createdAt: null,
  isEmergencyLaunch: false,
  emergencyLaunchReason: null,
  checkForUpdateAsync: vi.fn(),
  fetchUpdateAsync: vi.fn(),
  reloadAsync: vi.fn(),
}));

vi.mock('@/services/logger', () => ({
  logger: loggerMock,
}));

function makeRuntime(overrides: Partial<RuntimeSnapshot> = {}): RuntimeSnapshot {
  return {
    appVersion: '0.1.0',
    androidVersionCode: 3,
    appEnv: 'production',
    isOtaEnabled: true,
    isApkCheckEnabled: true,
    runtimeVersion: 'production-android-1',
    updateId: null,
    isEmbeddedLaunch: true,
    createdAt: null,
    isEmergencyLaunch: false,
    emergencyLaunchReason: null,
    ...overrides,
  };
}

function makeDriver(
  runtimeOverrides: Partial<RuntimeSnapshot> = {},
  methodOverrides: Partial<UpdatesDriver> = {},
): UpdatesDriver {
  const runtime = makeRuntime(runtimeOverrides);
  return {
    getRuntimeSnapshot: () => runtime,
    checkOtaUpdate: vi.fn(async () => ({ hasUpdate: false })),
    fetchOtaUpdate: vi.fn(async () => ({ downloaded: false })),
    reload: vi.fn(async () => undefined),
    checkApkRelease: vi.fn(async () => null),
    downloadApk: vi.fn(async () => ({ uri: 'file:///updates/fenchichun-0.2.0.apk' })),
    installApk: vi.fn(async () => undefined),
    openExternalUrl: vi.fn(async () => undefined),
    ...methodOverrides,
  };
}

const sampleApk: ApkAvailableInfo = {
  version: '0.2.0',
  versionCode: 4,
  runtimeVersion: 'production-android-2',
  downloadUrl: 'https://fcc.release.jianwang.de/releases/fenchichun/latest.apk',
  sizeBytes: 15_728_640,
};

describe('stores/updates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sets status to unavailable when neither OTA nor APK check is enabled', () => {
    const driver = makeDriver({ isOtaEnabled: false, isApkCheckEnabled: false });
    useUpdateStore.getState()._resetForTest(driver);

    expect(useUpdateStore.getState().status).toEqual({ phase: 'unavailable' });
  });

  it('transitions idle -> checking -> up-to-date when no updates exist', async () => {
    const driver = makeDriver();
    useUpdateStore.getState()._resetForTest(driver);

    await useUpdateStore.getState().checkAndDownload();
    expect(useUpdateStore.getState().status.phase).toBe('up-to-date');
    expect(driver.checkApkRelease).toHaveBeenCalledTimes(1);
    expect(driver.checkOtaUpdate).toHaveBeenCalledTimes(1);
  });

  it('downloads OTA update to ready and reloads cleanly', async () => {
    const driver = makeDriver(
      {},
      {
        checkOtaUpdate: vi.fn(async () => ({ hasUpdate: true })),
        fetchOtaUpdate: vi.fn(async () => ({ downloaded: true, updateId: 'u-123' })),
      },
    );
    useUpdateStore.getState()._resetForTest(driver);

    await useUpdateStore.getState().checkAndDownload();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'ready',
      downloadedUpdateId: 'u-123',
    });

    await useUpdateStore.getState().applyUpdate();
    expect(driver.reload).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState().status).toEqual({ phase: 'restarting' });
  });

  it('handles rollback-to-embedded directive as ready and recovers if reload fails', async () => {
    const driver = makeDriver(
      {},
      {
        checkOtaUpdate: vi.fn(async () => ({ hasUpdate: true })),
        fetchOtaUpdate: vi.fn(async () => ({ downloaded: true })),
        reload: vi.fn(async () => {
          throw new Error('native reload failed');
        }),
      },
    );
    useUpdateStore.getState()._resetForTest(driver);

    await useUpdateStore.getState().checkAndDownload();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'ready',
      downloadedUpdateId: undefined,
    });

    await useUpdateStore.getState().applyUpdate();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'error',
      message: '重启失败，请完全关闭应用后重新打开',
    });
    expect(loggerMock.error).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent checkAndDownload calls (single-flight)', async () => {
    let resolveCheck!: (value: { hasUpdate: boolean }) => void;
    const checkOtaUpdate = vi.fn(
      () =>
        new Promise<{ hasUpdate: boolean }>((resolve) => {
          resolveCheck = resolve;
        }),
    );
    const driver = makeDriver({ isApkCheckEnabled: false }, { checkOtaUpdate });
    useUpdateStore.getState()._resetForTest(driver);

    const p1 = useUpdateStore.getState().checkAndDownload();
    const p2 = useUpdateStore.getState().checkAndDownload();
    expect(useUpdateStore.getState().status).toEqual({ phase: 'checking' });

    resolveCheck({ hasUpdate: false });
    await Promise.all([p1, p2]);
    expect(checkOtaUpdate).toHaveBeenCalledTimes(1);
  });

  it('syncs native cold-start states without leaking silent errors to UI', () => {
    const driver = makeDriver();
    useUpdateStore.getState()._resetForTest(driver);

    useUpdateStore.getState().syncNativeSnapshot({
      isStartupProcedureRunning: true,
      isChecking: true,
      isDownloading: false,
      isUpdatePending: false,
    });
    expect(useUpdateStore.getState().status).toEqual({ phase: 'checking' });

    useUpdateStore.getState().syncNativeSnapshot({
      isStartupProcedureRunning: true,
      isChecking: false,
      isDownloading: true,
      isUpdatePending: false,
      downloadProgress: 0.42,
    });
    expect(useUpdateStore.getState().status).toEqual({ phase: 'downloading', progress: 0.42 });

    useUpdateStore.getState().syncNativeSnapshot({
      isStartupProcedureRunning: false,
      isChecking: false,
      isDownloading: false,
      isUpdatePending: true,
      downloadedUpdateId: 'bg-999',
    });
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'ready',
      downloadedUpdateId: 'bg-999',
    });

    // 后台静默错误仅记日志，不覆盖状态
    useUpdateStore.getState().syncNativeSnapshot({
      isStartupProcedureRunning: false,
      isChecking: false,
      isDownloading: false,
      isUpdatePending: true,
      downloadedUpdateId: 'bg-999',
      checkError: new Error('network timeout'),
    });
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'ready',
      downloadedUpdateId: 'bg-999',
    });
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);
  });

  it('prioritizes APK update over OTA and opens external download safely', async () => {
    const driver = makeDriver(
      {},
      {
        checkApkRelease: vi.fn(async () => sampleApk),
        checkOtaUpdate: vi.fn(async () => ({ hasUpdate: true })),
      },
    );
    useUpdateStore.getState()._resetForTest(driver);

    await useUpdateStore.getState().checkAndDownload();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'apk-available',
      apk: sampleApk,
    });
    expect(driver.checkOtaUpdate).not.toHaveBeenCalled();

    // 原生 snapshot 不得覆盖 apk-available
    useUpdateStore.getState().syncNativeSnapshot({
      isStartupProcedureRunning: false,
      isChecking: false,
      isDownloading: false,
      isUpdatePending: true,
      downloadedUpdateId: 'bg-1',
    });
    expect(useUpdateStore.getState().status.phase).toBe('apk-available');

    expect(await useUpdateStore.getState().openApkDownload()).toBe(true);
    expect(driver.openExternalUrl).toHaveBeenCalledWith(sampleApk.downloadUrl);

    vi.mocked(driver.openExternalUrl).mockRejectedValueOnce(new Error('cannot open'));
    expect(await useUpdateStore.getState().openApkDownload()).toBe(false);
    expect(useUpdateStore.getState().status.phase).toBe('apk-available');
  });

  it('reports error when APK check fails and OTA has no update, but continues OTA if OTA has update', async () => {
    const driver1 = makeDriver(
      {},
      {
        checkApkRelease: vi.fn(async () => {
          throw new Error('network error');
        }),
        checkOtaUpdate: vi.fn(async () => ({ hasUpdate: false })),
      },
    );
    useUpdateStore.getState()._resetForTest(driver1);
    await useUpdateStore.getState().checkAndDownload();
    expect(useUpdateStore.getState().status.phase).toBe('error');

    const driver2 = makeDriver(
      {},
      {
        checkApkRelease: vi.fn(async () => {
          throw new Error('network error');
        }),
        checkOtaUpdate: vi.fn(async () => ({ hasUpdate: true })),
        fetchOtaUpdate: vi.fn(async () => ({ downloaded: true, updateId: 'ota-2' })),
      },
    );
    useUpdateStore.getState()._resetForTest(driver2);
    await useUpdateStore.getState().checkAndDownload();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'ready',
      downloadedUpdateId: 'ota-2',
    });
  });

  it('runs checkApkSilently once and ignores errors without setting error phase', async () => {
    const driverFail = makeDriver(
      {},
      {
        checkApkRelease: vi.fn(async () => {
          throw new Error('offline');
        }),
      },
    );
    useUpdateStore.getState()._resetForTest(driverFail);
    await useUpdateStore.getState().checkApkSilently();
    await useUpdateStore.getState().checkApkSilently();
    expect(driverFail.checkApkRelease).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState().status).toEqual({ phase: 'idle' });
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);

    const driverHit = makeDriver({}, { checkApkRelease: vi.fn(async () => sampleApk) });
    useUpdateStore.getState()._resetForTest(driverHit);
    await useUpdateStore.getState().checkApkSilently();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'apk-available',
      apk: sampleApk,
    });
  });

  it('allows a forced silent APK recheck on foreground', async () => {
    const checkApkRelease = vi.fn(async () => null);
    const driver = makeDriver({}, { checkApkRelease });
    useUpdateStore.getState()._resetForTest(driver);
    await useUpdateStore.getState().checkApkSilently();
    await useUpdateStore.getState().checkApkSilently();
    expect(checkApkRelease).toHaveBeenCalledTimes(1);
    await useUpdateStore.getState().checkApkSilently(true);
    expect(checkApkRelease).toHaveBeenCalledTimes(2);
  });

  it('downloads APK with progress into ready and installs it', async () => {
    let progressCallback: ((progress: ApkDownloadProgress) => void) | undefined;
    let resolveDownload: ((value: { uri: string }) => void) | undefined;
    const downloadApk = vi.fn(
      (
        _apk: ApkAvailableInfo,
        onProgress: (progress: ApkDownloadProgress) => void,
      ) =>
        new Promise<{ uri: string }>((resolve) => {
          progressCallback = onProgress;
          resolveDownload = resolve;
        }),
    );
    const installApk = vi.fn(async () => undefined);
    const driver = makeDriver(
      {},
      {
        checkApkRelease: vi.fn(async () => sampleApk),
        downloadApk,
        installApk,
      },
    );
    useUpdateStore.getState()._resetForTest(driver);
    await useUpdateStore.getState().checkAndDownload();
    expect(useUpdateStore.getState().status.phase).toBe('apk-available');

    const pending = useUpdateStore.getState().downloadApkUpdate();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'apk-downloading',
      apk: sampleApk,
      progress: 0,
    });

    progressCallback?.({ written: 50, total: 100, ratio: 0.5 });
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'apk-downloading',
      apk: sampleApk,
      progress: 0.5,
    });

    resolveDownload?.({ uri: 'file:///updates/fenchichun-0.2.0.apk' });
    await pending;
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'apk-ready',
      apk: sampleApk,
      apkUri: 'file:///updates/fenchichun-0.2.0.apk',
    });

    await useUpdateStore.getState().installApkUpdate();
    expect(installApk).toHaveBeenCalledWith('file:///updates/fenchichun-0.2.0.apk');
  });

  it('records APK download failure and allows retrying', async () => {
    const downloadApk = vi
      .fn()
      .mockRejectedValueOnce(new Error('安装包下载失败（HTTP 502）'))
      .mockResolvedValueOnce({ uri: 'file:///updates/fenchichun-0.2.0.apk' });
    const driver = makeDriver(
      {},
      {
        checkApkRelease: vi.fn(async () => sampleApk),
        downloadApk,
      },
    );
    useUpdateStore.getState()._resetForTest(driver);
    await useUpdateStore.getState().checkAndDownload();
    await useUpdateStore.getState().downloadApkUpdate();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'apk-error',
      apk: sampleApk,
      message: '安装包下载失败（HTTP 502）',
    });

    await useUpdateStore.getState().downloadApkUpdate();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'apk-ready',
      apk: sampleApk,
      apkUri: 'file:///updates/fenchichun-0.2.0.apk',
    });
  });

  it('reports installer launch failure as an APK error', async () => {
    const installApk = vi.fn(async () => {
      throw new Error('no activity');
    });
    const driver = makeDriver(
      {},
      {
        checkApkRelease: vi.fn(async () => sampleApk),
        installApk,
      },
    );
    useUpdateStore.getState()._resetForTest(driver);
    await useUpdateStore.getState().checkAndDownload();
    await useUpdateStore.getState().downloadApkUpdate();
    await useUpdateStore.getState().installApkUpdate();
    expect(useUpdateStore.getState().status).toEqual({
      phase: 'apk-error',
      apk: sampleApk,
      message: '无法打开系统安装器，请确认已允许本应用安装未知应用',
    });
  });

  it('refreshes hot update directly without checking APK and reloads', async () => {
    const driver = makeDriver(
      { isApkCheckEnabled: true },
      {
        checkOtaUpdate: vi.fn(async () => ({ hasUpdate: true })),
        fetchOtaUpdate: vi.fn(async () => ({ downloaded: true, updateId: 'ota-hot-1' })),
      },
    );
    useUpdateStore.getState()._resetForTest(driver);

    const result = await useUpdateStore.getState().refreshHotUpdate();
    expect(result).toEqual({ ok: true, message: '热更资源已更新，正在重新加载…' });
    expect(driver.checkApkRelease).not.toHaveBeenCalled();
    expect(driver.checkOtaUpdate).toHaveBeenCalledTimes(1);
    expect(driver.fetchOtaUpdate).toHaveBeenCalledTimes(1);
    expect(driver.reload).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState().status).toEqual({ phase: 'restarting' });
  });

  it('reloads with a latest message when OTA has no update', async () => {
    const driver = makeDriver(
      {},
      {
        checkOtaUpdate: vi.fn(async () => ({ hasUpdate: false })),
      },
    );
    useUpdateStore.getState()._resetForTest(driver);

    const result = await useUpdateStore.getState().refreshHotUpdate();
    expect(result).toEqual({ ok: true, message: '热更资源已是最新，正在重新加载…' });
    expect(driver.fetchOtaUpdate).not.toHaveBeenCalled();
    expect(driver.reload).toHaveBeenCalledTimes(1);
  });

  it('reports unsupported hot refresh when OTA is disabled', async () => {
    const driver = makeDriver({ isOtaEnabled: false });
    useUpdateStore.getState()._resetForTest(driver);

    const result = await useUpdateStore.getState().refreshHotUpdate();
    expect(result).toEqual({ ok: false, message: '当前版本不支持刷新热更资源' });
    expect(driver.checkOtaUpdate).not.toHaveBeenCalled();
    expect(driver.reload).not.toHaveBeenCalled();
  });

  it('restores previous status and reports failure when hot refresh fails', async () => {
    const driver = makeDriver(
      {},
      {
        checkOtaUpdate: vi.fn(async () => {
          throw new Error('offline');
        }),
      },
    );
    useUpdateStore.getState()._resetForTest(driver);

    const result = await useUpdateStore.getState().refreshHotUpdate();
    expect(result).toEqual({ ok: false, message: '刷新失败：offline' });
    expect(useUpdateStore.getState().status).toEqual({ phase: 'idle' });
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);
  });
});
