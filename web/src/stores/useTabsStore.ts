import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface PageTab {
  key: string;
  label: string;
  href: string;
  closable: boolean;
}

export const HOME_TAB: PageTab = Object.freeze({
  key: '/dashboard',
  label: '工作台',
  href: '/dashboard',
  closable: false,
});

const LEGACY_DISTILLER_PERIOD_RE =
  /^\/distiller-grains\/(today|yesterday|week|last-week|month|last-month|detail)$/;
const LEGACY_MATERIAL_PERIOD_RE =
  /^\/material-stats\/(wood-chips|other|koji)\/(today|yesterday|week|last-week|month|last-month|detail)$/;

function normalizeStatsPath(rawPath: string, query: string): { path: string; href: string } | null {
  const distillerMatch = LEGACY_DISTILLER_PERIOD_RE.exec(rawPath);
  if (distillerMatch) {
    const period = distillerMatch[1];
    const search = new URLSearchParams(query);
    if (period !== 'today' && !search.has('period')) {
      search.set('period', period);
    }
    const qs = search.toString();
    return { path: '/distiller-grains', href: qs ? `/distiller-grains?${qs}` : '/distiller-grains' };
  }
  const materialMatch = LEGACY_MATERIAL_PERIOD_RE.exec(rawPath);
  if (materialMatch) {
    const [, section, period] = materialMatch;
    const base = `/material-stats/${section}`;
    const search = new URLSearchParams(query);
    if (period !== 'today' && !search.has('period')) {
      search.set('period', period);
    }
    const qs = search.toString();
    return { path: base, href: qs ? `${base}?${qs}` : base };
  }
  return null;
}

function normalizeTab(tab: PageTab): PageTab {
  const [keyPath] = tab.key.split('?');
  const [hrefPath, hrefQuery = ''] = tab.href.split('?');
  const normalized = normalizeStatsPath(keyPath, hrefQuery) ?? normalizeStatsPath(hrefPath, hrefQuery);
  if (!normalized) {
    return tab;
  }
  return {
    ...tab,
    key: normalized.path,
    href: normalized.href,
  };
}

function ensureHomeTab(tabs: PageTab[] | undefined): PageTab[] {
  const safeTabs = Array.isArray(tabs)
    ? tabs.filter(
        (tab): tab is PageTab =>
          Boolean(tab) &&
          typeof tab.key === 'string' &&
          typeof tab.label === 'string' &&
          typeof tab.href === 'string',
      )
    : [];
  const byKey = new Map<string, PageTab>();
  for (const rawTab of safeTabs) {
    const tab = normalizeTab(rawTab);
    if (tab.key === HOME_TAB.key) continue;
    byKey.set(tab.key, tab);
  }
  return [HOME_TAB, ...byKey.values()];
}

interface TabsState {
  tabs: PageTab[];
  openTab: (tab: PageTab) => void;
  closeTab: (key: string) => void;
  closeTabs: (keys: string[]) => void;
  resetTabs: () => void;
}

export const useTabsStore = create<TabsState>()(
  persist(
    (set) => ({
      tabs: [HOME_TAB],
      openTab: (rawTab) =>
        set((state) => {
          const tab = normalizeTab(rawTab);
          const existing = state.tabs.find((item) => item.key === tab.key);
          if (existing) {
            if (existing.label === tab.label && existing.href === tab.href) return state;
            return {
              tabs: state.tabs.map((item) =>
                item.key === tab.key ? { ...item, label: tab.label, href: tab.href } : item,
              ),
            };
          }
          return { tabs: [...state.tabs, tab] };
        }),
      closeTab: (key) =>
        set((state) => ({
          tabs: state.tabs.filter((tab) => tab.key !== key || !tab.closable),
        })),
      closeTabs: (keys) =>
        set((state) => {
          const removing = new Set(keys);
          const tabs = state.tabs.filter((tab) => !tab.closable || !removing.has(tab.key));
          return tabs.length === state.tabs.length ? state : { tabs };
        }),
      resetTabs: () => set({ tabs: [HOME_TAB] }),
    }),
    {
      name: 'admin-page-tabs',
      version: 1,
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({ tabs: state.tabs }),
      merge: (persisted, current) => ({
        ...current,
        tabs: ensureHomeTab((persisted as { tabs?: PageTab[] } | undefined)?.tabs),
      }),
    },
  ),
);
