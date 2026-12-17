import { Platform } from 'react-native';
import { logger } from '@/services/logger';
import { getStorageErrorMessage, withStorageTimeout } from './timeout';
import { getWebLocalStorage } from './web';

const memoryKv = new Map<string, string>();

async function loadKvStore() {
  if (Platform.OS === 'web' || process.env.VITEST) {
    return null;
  }
  try {
    const mod = await import('expo-sqlite/kv-store');
    return mod.default;
  } catch (error) {
    logger.warn('storage.kv', 'Failed to load expo-sqlite/kv-store', {
      context: { error: getStorageErrorMessage(error) },
    });
    return null;
  }
}

export const kvStorage = {
  async getItem(key: string): Promise<string | null> {
    const web = getWebLocalStorage();
    if (web) {
      try {
        return web.getItem(key);
      } catch (error) {
        logger.warn('storage.kv', 'Web kvStorage getItem failed, falling back to memory', {
          context: { key, error: getStorageErrorMessage(error) },
        });
        return memoryKv.get(key) ?? null;
      }
    }
    const store = await loadKvStore();
    if (!store) {
      return memoryKv.get(key) ?? null;
    }
    try {
      return await withStorageTimeout(store.getItem(key), `kvStorage.getItem(${key})`);
    } catch (error) {
      logger.warn('storage.kv', 'Native kvStorage getItem failed, falling back to memory', {
        context: { key, error: getStorageErrorMessage(error) },
      });
      return memoryKv.get(key) ?? null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    memoryKv.set(key, value);
    const web = getWebLocalStorage();
    if (web) {
      try {
        web.setItem(key, value);
      } catch (error) {
        logger.warn('storage.kv', 'Web kvStorage setItem failed, kept in memory', {
          context: { key, error: getStorageErrorMessage(error) },
        });
      }
      return;
    }
    const store = await loadKvStore();
    if (!store) return;
    try {
      await withStorageTimeout(store.setItem(key, value), `kvStorage.setItem(${key})`);
    } catch (error) {
      logger.warn('storage.kv', 'Native kvStorage setItem failed, kept in memory', {
        context: { key, error: getStorageErrorMessage(error) },
      });
    }
  },

  async removeItem(key: string): Promise<void> {
    memoryKv.delete(key);
    const web = getWebLocalStorage();
    if (web) {
      try {
        web.removeItem(key);
      } catch (error) {
        logger.warn('storage.kv', 'Web kvStorage removeItem failed', {
          context: { key, error: getStorageErrorMessage(error) },
        });
      }
      return;
    }
    const store = await loadKvStore();
    if (!store) return;
    try {
      await withStorageTimeout(store.removeItem(key), `kvStorage.removeItem(${key})`);
    } catch (error) {
      logger.warn('storage.kv', 'Native kvStorage removeItem failed', {
        context: { key, error: getStorageErrorMessage(error) },
      });
    }
  },
};
