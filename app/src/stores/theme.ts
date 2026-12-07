import { create } from 'zustand';
import type { ThemePreference } from '@/design-system';
import { kvStorage } from '@/services/storage';

const THEME_STORAGE_KEY = 'fenchichun.theme.v1';

function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

interface ThemeState {
  preference: ThemePreference;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setPreference: (preference: ThemePreference) => Promise<void>;
}

export const useThemeStore = create<ThemeState>((set) => ({
  preference: 'system',
  hydrated: false,

  async hydrate() {
    const stored = await kvStorage.getItem(THEME_STORAGE_KEY);
    set({
      preference: isThemePreference(stored) ? stored : 'system',
      hydrated: true,
    });
  },

  async setPreference(preference) {
    set({ preference });
    await kvStorage.setItem(THEME_STORAGE_KEY, preference);
  },
}));
