import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cn } from '@/components/ui/cn';
import { getBreakpoint, getHorizontalPaddingClass } from '@/design-system/layout/breakpoints';
import { useThemeStore } from '@/stores/theme';
import { SYNC_STATE_META, type SyncState } from '@/types';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '0.1.0', extra: {} } },
}));

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: vi.fn(),
}));

vi.mock('drizzle-orm/expo-sqlite', () => ({
  drizzle: vi.fn(),
}));

vi.mock('expo-sqlite/kv-store', () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

describe('design-system & contracts', () => {
  beforeEach(async () => {
    await useThemeStore.getState().setPreference('system');
  });

  it('resolves breakpoints and horizontal padding classes strictly by logical width', () => {
    expect(getBreakpoint(360)).toBe('compact');
    expect(getBreakpoint(599)).toBe('compact');
    expect(getBreakpoint(600)).toBe('medium');
    expect(getBreakpoint(839)).toBe('medium');
    expect(getBreakpoint(840)).toBe('expanded');
    expect(getBreakpoint(1024)).toBe('expanded');

    expect(getHorizontalPaddingClass('compact')).toBe('px-4');
    expect(getHorizontalPaddingClass('medium')).toBe('px-6');
    expect(getHorizontalPaddingClass('expanded')).toBe('px-8');
  });

  it('persists and hydrates theme preference in theme store', async () => {
    expect(useThemeStore.getState().preference).toBe('system');

    await useThemeStore.getState().setPreference('dark');
    expect(useThemeStore.getState().preference).toBe('dark');

    await useThemeStore.getState().hydrate();
    expect(useThemeStore.getState().hydrated).toBe(true);
    expect(useThemeStore.getState().preference).toBe('dark');
  });

  it('defines metadata for all SyncState variants', () => {
    const states: SyncState[] = ['local-only', 'pending', 'syncing', 'synced', 'failed'];
    for (const state of states) {
      expect(SYNC_STATE_META[state]).toBeDefined();
      expect(SYNC_STATE_META[state].label).toBeTruthy();
      expect(SYNC_STATE_META[state].description).toBeTruthy();
    }
  });

  it('keeps custom font-size tokens distinct from text-color classes in cn()', () => {
    const titleMerged = cn('text-title', 'text-foreground');
    expect(titleMerged).toContain('text-title');
    expect(titleMerged).toContain('text-foreground');

    const buttonMerged = cn('text-brand-foreground', 'text-body');
    expect(buttonMerged).toContain('text-brand-foreground');
    expect(buttonMerged).toContain('text-body');

    expect(cn('text-body', 'text-title')).toBe('text-title');
    expect(cn('text-foreground', 'text-brand')).toBe('text-brand');
  });
});
