import { describe, expect, it } from 'vitest';
import type { RuntimeSnapshot } from '@/services/updates/types';
import {
  compareSemver,
  evaluateApkUpdate,
  formatApkSize,
  formatRuntimeDiagnostic,
  parseApkReleaseMetadata,
  parseRuntimeVersion,
  resolveSafeApkUrl,
} from '@/services/updates/apkRelease';

const baseLocal = {
  appEnv: 'production' as const,
  appVersion: '0.1.0',
  androidVersionCode: 3,
  runtimeVersion: 'production-android-1',
};

const basePolicy = {
  allowedOrigin: 'https://fcc.release.jianwang.de',
  defaultApkUrl: 'https://fcc.release.jianwang.de/releases/fenchichun/latest.apk',
  requireHttps: true,
};

describe('services/updates/apkRelease', () => {
  it('parses valid runtimeVersion and rejects invalid ones', () => {
    expect(parseRuntimeVersion('production-android-1')).toEqual({
      appEnv: 'production',
      android: 1,
    });
    expect(parseRuntimeVersion('staging-android-12')).toEqual({
      appEnv: 'staging',
      android: 12,
    });
    expect(parseRuntimeVersion('production-android-0')).toBeNull();
    expect(parseRuntimeVersion('prod-android-1')).toBeNull();
    expect(parseRuntimeVersion(null)).toBeNull();
  });

  it('compares semver strings strictly', () => {
    expect(compareSemver('0.2.0', '0.1.0')).toBe(1);
    expect(compareSemver('v0.1.0', '0.1.0')).toBe(0);
    expect(compareSemver('0.1.0', '0.1.1')).toBe(-1);
    expect(compareSemver('0.1.0-beta', '0.1.0')).toBeNull();
  });

  it('enforces same-origin and HTTPS for APK download URLs', () => {
    expect(
      resolveSafeApkUrl(
        'https://fcc.release.jianwang.de/releases/fenchichun/v2.apk',
        basePolicy.defaultApkUrl,
        basePolicy.allowedOrigin,
        true,
      ),
    ).toBe('https://fcc.release.jianwang.de/releases/fenchichun/v2.apk');
    expect(
      resolveSafeApkUrl(
        'https://evil.example.com/app.apk',
        basePolicy.defaultApkUrl,
        basePolicy.allowedOrigin,
        true,
      ),
    ).toBeNull();
    expect(
      resolveSafeApkUrl(
        'http://fcc.release.jianwang.de/releases/fenchichun/v2.apk',
        basePolicy.defaultApkUrl,
        basePolicy.allowedOrigin,
        true,
      ),
    ).toBeNull();
    expect(
      resolveSafeApkUrl(undefined, basePolicy.defaultApkUrl, basePolicy.allowedOrigin, true),
    ).toBe(basePolicy.defaultApkUrl);
  });

  it('validates latest.json metadata shape', () => {
    expect(parseApkReleaseMetadata(null)).toBeNull();
    expect(parseApkReleaseMetadata({ version: '' })).toBeNull();
    expect(parseApkReleaseMetadata({ version: '0.2.0', versionCode: 0 })).toBeNull();
    expect(parseApkReleaseMetadata({ version: '0.2.0', size: -1 })).toBeNull();
    expect(
      parseApkReleaseMetadata({
        version: '0.2.0',
        versionCode: 4,
        runtimeVersion: 'production-android-2',
        size: 1024,
        notes: '支持新扫码',
      }),
    ).toEqual({
      version: '0.2.0',
      versionCode: 4,
      runtimeVersion: 'production-android-2',
      size: 1024,
      notes: '支持新扫码',
    });
  });

  it('detects higher runtimeVersion or versionCode and isolates environments', () => {
    expect(
      evaluateApkUpdate(
        baseLocal,
        { version: '0.1.0', runtimeVersion: 'production-android-2', versionCode: 3 },
        basePolicy,
      ),
    ).toEqual({
      version: '0.1.0',
      versionCode: 3,
      runtimeVersion: 'production-android-2',
      downloadUrl: basePolicy.defaultApkUrl,
    });

    expect(
      evaluateApkUpdate(
        baseLocal,
        { version: '0.1.1', runtimeVersion: 'production-android-1', versionCode: 4, size: 12_582_912 },
        basePolicy,
      ),
    ).toEqual({
      version: '0.1.1',
      versionCode: 4,
      runtimeVersion: 'production-android-1',
      downloadUrl: basePolicy.defaultApkUrl,
      sizeBytes: 12_582_912,
    });

    // 跨环境隔离：staging 元数据不得提示给 production
    expect(
      evaluateApkUpdate(
        baseLocal,
        { version: '0.9.0', runtimeVersion: 'staging-android-99', versionCode: 99 },
        basePolicy,
      ),
    ).toBeNull();

    // 当前线上 0.1.0 无 versionCode 与 runtimeVersion 时零误报
    expect(evaluateApkUpdate(baseLocal, { version: '0.1.0' }, basePolicy)).toBeNull();

    // 降级忽略
    expect(
      evaluateApkUpdate(
        baseLocal,
        { version: '0.0.9', runtimeVersion: 'production-android-1', versionCode: 2 },
        basePolicy,
      ),
    ).toBeNull();

    // 无 versionCode / runtimeVersion 时回退 Semver 严格大于
    expect(evaluateApkUpdate(baseLocal, { version: '0.2.0', notes: '更新' }, basePolicy)).toEqual({
      version: '0.2.0',
      downloadUrl: basePolicy.defaultApkUrl,
      notes: '更新',
    });
  });

  it('formats APK size and runtime diagnostics', () => {
    expect(formatApkSize(undefined)).toBeNull();
    expect(formatApkSize(0)).toBeNull();
    expect(formatApkSize(512 * 1024)).toBe('512 KB');
    expect(formatApkSize(24.5 * 1024 * 1024)).toBe('24.5 MB');

    const baseRuntime: RuntimeSnapshot = {
      appVersion: '0.1.0',
      androidVersionCode: 3,
      appEnv: 'production',
      isOtaEnabled: false,
      isApkCheckEnabled: false,
      runtimeVersion: null,
      updateId: null,
      isEmbeddedLaunch: true,
      createdAt: null,
      isEmergencyLaunch: false,
      emergencyLaunchReason: null,
    };
    expect(formatRuntimeDiagnostic(baseRuntime)).toBe('未启用 OTA');
    expect(
      formatRuntimeDiagnostic({
        ...baseRuntime,
        isOtaEnabled: true,
        runtimeVersion: 'production-android-1',
      }),
    ).toBe('production-android-1 · 内置版本');
    expect(
      formatRuntimeDiagnostic({
        ...baseRuntime,
        isOtaEnabled: true,
        runtimeVersion: 'production-android-1',
        updateId: 'abcdef12-3456-7890',
        isEmergencyLaunch: true,
      }),
    ).toBe('production-android-1 · abcdef12 · 异常回退');
  });

  it('parses builder latest.json metadata and resolves the filename against the manifest', () => {
    const metadata = parseApkReleaseMetadata({
      version: '0.1.1',
      timestamp: '20261215-010203',
      filename: 'fenchichun-0.1.1-20261215-010203.apk',
      sha256: 'a'.repeat(64),
      md5: 'b'.repeat(32),
      size: 48_887_191,
      abi: 'arm64-v8a',
      commit: 'abc1234',
      branch: 'main',
    });
    expect(metadata).toEqual({
      version: '0.1.1',
      filename: 'fenchichun-0.1.1-20261215-010203.apk',
      sha256: 'a'.repeat(64),
      md5: 'b'.repeat(32),
      size: 48_887_191,
      timestamp: '20261215-010203',
      commit: 'abc1234',
    });
    expect(
      evaluateApkUpdate(baseLocal, metadata!, {
        allowedOrigin: 'https://fcc.release.jianwang.de',
        defaultApkUrl: 'https://fcc.release.jianwang.de/releases/fenchichun/latest.apk',
        requireHttps: true,
        manifestUrl: 'https://fcc.release.jianwang.de/releases/fenchichun/latest.json',
      }),
    ).toEqual({
      version: '0.1.1',
      downloadUrl:
        'https://fcc.release.jianwang.de/releases/fenchichun/fenchichun-0.1.1-20261215-010203.apk',
      filename: 'fenchichun-0.1.1-20261215-010203.apk',
      sha256: 'a'.repeat(64),
      md5: 'b'.repeat(32),
      sizeBytes: 48_887_191,
      publishedAt: '20261215-010203',
    });
  });

  it('rejects malformed APK hashes', () => {
    expect(parseApkReleaseMetadata({ version: '0.1.1', sha256: 'abc' })).toBeNull();
    expect(parseApkReleaseMetadata({ version: '0.1.1', md5: 'abc' })).toBeNull();
  });
});
