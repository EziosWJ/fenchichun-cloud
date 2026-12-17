import { Platform } from 'react-native';
import { logger } from '@/services/logger';
import {
  delayMs,
  getStorageErrorMessage,
  StorageTimeoutError,
  withStorageTimeout,
} from './timeout';
import { getWebLocalStorage } from './web';

const memoryStore = new Map<string, string>();
const SECURE_READ_RETRY_DELAY_MS = 150;

async function loadSecureStore() {
  if (Platform.OS === 'web' || process.env.VITEST) {
    return null;
  }
  try {
    return await import('expo-secure-store');
  } catch (error) {
    logger.warn('storage.secure', 'Failed to load expo-secure-store', {
      context: { error: getStorageErrorMessage(error) },
    });
    return null;
  }
}

async function readNativeItem(
  mod: NonNullable<Awaited<ReturnType<typeof loadSecureStore>>>,
  key: string,
): Promise<string | null> {
  try {
    return await withStorageTimeout(mod.getItemAsync(key), `secureStorage.getItem(${key})`);
  } catch (error) {
    if (error instanceof StorageTimeoutError) {
      throw error;
    }
    await delayMs(SECURE_READ_RETRY_DELAY_MS);
    return await withStorageTimeout(mod.getItemAsync(key), `secureStorage.getItem(${key})`);
  }
}

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const web = getWebLocalStorage();
    if (web) {
      try {
        return web.getItem(key);
      } catch (error) {
        logger.warn('storage.secure', 'Web secureStorage getItem failed, falling back to memory', {
          context: { key, error: getStorageErrorMessage(error) },
        });
        return memoryStore.get(key) ?? null;
      }
    }
    const mod = await loadSecureStore();
    if (!mod) {
      return memoryStore.get(key) ?? null;
    }
    try {
      return await readNativeItem(mod, key);
    } catch (error) {
      logger.warn('storage.secure', 'Native secureStorage getItem failed, falling back to memory', {
        context: { key, error: getStorageErrorMessage(error) },
      });
      return memoryStore.get(key) ?? null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    memoryStore.set(key, value);
    const web = getWebLocalStorage();
    if (web) {
      try {
        web.setItem(key, value);
      } catch (error) {
        logger.warn('storage.secure', 'Web secureStorage setItem failed, kept in memory', {
          context: { key, error: getStorageErrorMessage(error) },
        });
      }
      return;
    }
    const mod = await loadSecureStore();
    if (!mod) return;
    try {
      await withStorageTimeout(mod.setItemAsync(key, value), `secureStorage.setItem(${key})`);
    } catch (error) {
      logger.warn('storage.secure', 'Native secureStorage setItem failed, kept in memory', {
        context: { key, error: getStorageErrorMessage(error) },
      });
    }
  },

  async removeItem(key: string): Promise<void> {
    memoryStore.delete(key);
    const web = getWebLocalStorage();
    if (web) {
      try {
        web.removeItem(key);
      } catch (error) {
        logger.warn('storage.secure', 'Web secureStorage removeItem failed', {
          context: { key, error: getStorageErrorMessage(error) },
        });
      }
      return;
    }
    const mod = await loadSecureStore();
    if (!mod) return;
    try {
      await withStorageTimeout(mod.deleteItemAsync(key), `secureStorage.removeItem(${key})`);
    } catch (error) {
      logger.warn('storage.secure', 'Native secureStorage removeItem failed', {
        context: { key, error: getStorageErrorMessage(error) },
      });
    }
  },
};
