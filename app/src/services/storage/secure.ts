import { Platform } from 'react-native';
import { getWebLocalStorage } from './web';

const memoryStore = new Map<string, string>();

async function loadSecureStore() {
  if (Platform.OS === 'web' || process.env.VITEST) {
    return null;
  }
  try {
    return await import('expo-secure-store');
  } catch {
    return null;
  }
}

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const web = getWebLocalStorage();
    if (web) {
      try {
        return web.getItem(key);
      } catch {
        return memoryStore.get(key) ?? null;
      }
    }
    const mod = await loadSecureStore();
    if (!mod) {
      return memoryStore.get(key) ?? null;
    }
    try {
      return await mod.getItemAsync(key);
    } catch {
      return memoryStore.get(key) ?? null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    memoryStore.set(key, value);
    const web = getWebLocalStorage();
    if (web) {
      try {
        web.setItem(key, value);
      } catch {
        // 浏览器禁用存储时继续用内存
      }
      return;
    }
    const mod = await loadSecureStore();
    if (!mod) return;
    try {
      await mod.setItemAsync(key, value);
    } catch {
      // 非原生测试环境降级内存
    }
  },

  async removeItem(key: string): Promise<void> {
    memoryStore.delete(key);
    const web = getWebLocalStorage();
    if (web) {
      try {
        web.removeItem(key);
      } catch {
        // 忽略删除异常
      }
      return;
    }
    const mod = await loadSecureStore();
    if (!mod) return;
    try {
      await mod.deleteItemAsync(key);
    } catch {
      // 忽略删除异常
    }
  },
};
