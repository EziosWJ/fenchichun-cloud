import { Platform } from 'react-native';
import { getWebLocalStorage } from './web';

const memoryKv = new Map<string, string>();

async function loadKvStore() {
  if (Platform.OS === 'web' || process.env.VITEST) {
    return null;
  }
  try {
    const mod = await import('expo-sqlite/kv-store');
    return mod.default;
  } catch {
    return null;
  }
}

export const kvStorage = {
  async getItem(key: string): Promise<string | null> {
    const web = getWebLocalStorage();
    if (web) {
      try {
        return web.getItem(key);
      } catch {
        return memoryKv.get(key) ?? null;
      }
    }
    const store = await loadKvStore();
    if (!store) {
      return memoryKv.get(key) ?? null;
    }
    try {
      return await store.getItem(key);
    } catch {
      return memoryKv.get(key) ?? null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    memoryKv.set(key, value);
    const web = getWebLocalStorage();
    if (web) {
      try {
        web.setItem(key, value);
      } catch {
        // 浏览器禁用存储时继续用内存
      }
      return;
    }
    const store = await loadKvStore();
    if (!store) return;
    try {
      await store.setItem(key, value);
    } catch {
      // 非原生测试环境降级内存
    }
  },

  async removeItem(key: string): Promise<void> {
    memoryKv.delete(key);
    const web = getWebLocalStorage();
    if (web) {
      try {
        web.removeItem(key);
      } catch {
        // 忽略清理异常
      }
      return;
    }
    const store = await loadKvStore();
    if (!store) return;
    try {
      await store.removeItem(key);
    } catch {
      // 忽略清理异常
    }
  },
};
