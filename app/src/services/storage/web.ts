import { Platform } from 'react-native';

let cached: Storage | null | undefined;

/**
 * Web 端用 localStorage 持久化登录态、服务器地址和主题。
 * 隐私模式或浏览器禁用存储时返回 null，调用方继续使用内存回退。
 */
export function getWebLocalStorage(): Storage | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return null;
  }
  if (cached !== undefined) {
    return cached;
  }
  try {
    const storage = window.localStorage;
    const probe = '__fcc_web_storage_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    cached = storage;
  } catch {
    cached = null;
  }
  return cached;
}
