import { Platform } from 'react-native';
import type { ApkAvailableInfo, ApkDownloadProgress } from './types';

const UPDATE_DIR_NAME = 'app-updates/';

type FileSystemLegacy = typeof import('expo-file-system/legacy');

async function loadFileSystem(): Promise<FileSystemLegacy> {
  return import('expo-file-system/legacy');
}

function updateDirectory(fs: FileSystemLegacy): string {
  if (!fs.documentDirectory) {
    throw new Error('设备存储不可用');
  }
  return `${fs.documentDirectory}${UPDATE_DIR_NAME}`;
}

function safeName(version: string): string {
  const cleaned = version.replace(/[^0-9A-Za-z._-]+/g, '_');
  return cleaned || 'update';
}

export function apkFileUri(fs: FileSystemLegacy, version: string): string {
  return `${updateDirectory(fs)}fenchichun-${safeName(version)}.apk`;
}

async function isCompleteFile(
  fs: FileSystemLegacy,
  uri: string,
  apk: ApkAvailableInfo,
): Promise<boolean> {
  const info = await fs.getInfoAsync(uri, { md5: true });
  if (!info.exists) return false;
  if (typeof apk.sizeBytes === 'number' && info.size !== apk.sizeBytes) return false;
  if (apk.md5 && info.md5?.toLowerCase() !== apk.md5) return false;
  return true;
}

async function removeOldApks(fs: FileSystemLegacy, keepUri: string): Promise<void> {
  const directory = updateDirectory(fs);
  const info = await fs.getInfoAsync(directory);
  if (!info.exists || !info.isDirectory) return;
  const names = await fs.readDirectoryAsync(directory);
  await Promise.all(
    names
      .filter((name) => name.endsWith('.apk') && `${directory}${name}` !== keepUri)
      .map((name) => fs.deleteAsync(`${directory}${name}`, { idempotent: true })),
  );
}

export async function downloadApkFile(
  apk: ApkAvailableInfo,
  onProgress: (progress: ApkDownloadProgress) => void,
): Promise<string> {
  const fs = await loadFileSystem();
  const directory = updateDirectory(fs);
  await fs.makeDirectoryAsync(directory, { intermediates: true });

  const target = apkFileUri(fs, apk.version);
  if (await isCompleteFile(fs, target, apk)) {
    if (typeof apk.sizeBytes === 'number') {
      onProgress({ written: apk.sizeBytes, total: apk.sizeBytes, ratio: 1 });
    }
    return target;
  }

  await fs.deleteAsync(target, { idempotent: true });
  const task = fs.createDownloadResumable(apk.downloadUrl, target, {}, (event) => {
    const total = event.totalBytesExpectedToWrite || apk.sizeBytes || 0;
    const written = event.totalBytesWritten;
    onProgress({
      written,
      total,
      ratio: total > 0 ? Math.min(1, written / total) : 0,
    });
  });

  const result = await task.downloadAsync();
  if (!result || result.status < 200 || result.status >= 300) {
    throw new Error(`安装包下载失败（HTTP ${result?.status ?? '未知'}）`);
  }
  if (!(await isCompleteFile(fs, target, apk))) {
    await fs.deleteAsync(target, { idempotent: true });
    throw new Error('安装包校验失败，请重试');
  }
  if (typeof apk.sizeBytes === 'number') {
    onProgress({ written: apk.sizeBytes, total: apk.sizeBytes, ratio: 1 });
  }
  void removeOldApks(fs, target).catch(() => undefined);
  return target;
}

export async function installApkFile(fileUri: string): Promise<void> {
  if (Platform.OS !== 'android') {
    throw new Error('仅 Android 支持安装更新包');
  }
  const fs = await loadFileSystem();
  const contentUri = await fs.getContentUriAsync(fileUri);
  const IntentLauncher = await import('expo-intent-launcher');
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    flags: 1,
    type: 'application/vnd.android.package-archive',
  });
}
