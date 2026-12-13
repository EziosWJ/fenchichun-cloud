import { create } from 'zustand';
import { kvStorage } from '@/services/storage';

export interface WorkspaceScope {
  serverUrl: string;
  userId: number;
  moduleIds?: string[];
}

export interface WorkspacePreferences {
  activeFactoryId: number | null;
  activeFactoryName: string | null;
  activeRoleView: string | null;
  recent: string[];
}

interface WorkspaceState extends WorkspacePreferences {
  scopeKey: string | null;
  loadForScope: (scope: WorkspaceScope) => Promise<void>;
  setActiveFactory: (factoryId: number | null, factoryName: string | null) => Promise<void>;
  setActiveRoleView: (roleCode: string | null) => Promise<void>;
  recordRecent: (moduleId: string) => Promise<void>;
  reset: () => void;
}

const INITIAL_PREFS: WorkspacePreferences = {
  activeFactoryId: null,
  activeFactoryName: null,
  activeRoleView: null,
  recent: [],
};

export const useWorkspaceStore = create<WorkspaceState>((set, get) => {
  let generation = 0;
  let writes = Promise.resolve();
  let allowed = new Set<string>();
  function persist() {
    const { scopeKey, activeFactoryId, activeFactoryName, activeRoleView, recent } = get();
    if (scopeKey) {
      const data = JSON.stringify({ activeFactoryId, activeFactoryName, activeRoleView, recent });
      writes = writes.then(() => kvStorage.setItem(scopeKey, data));
    }
    return writes;
  }

  return {
    ...INITIAL_PREFS,
    scopeKey: null,

    async loadForScope(scope) {
      const request = ++generation;
      const scopeKey = `fenchichun.workspace.v1:${scope.serverUrl}:${scope.userId}`;
      allowed = new Set(scope.moduleIds);
      set({ ...INITIAL_PREFS, scopeKey: null });
      await writes;
      const raw = await kvStorage.getItem(scopeKey);
      if (request !== generation) return;
      try {
        const data = JSON.parse(raw ?? '{}') as Partial<WorkspacePreferences>;
        const ids = Array.isArray(data.recent) ? data.recent : [];
        const recent = [...new Set(ids)].filter((id) => allowed.has(id)).slice(0, 4);
        set({
          scopeKey,
          recent,
          activeFactoryId: typeof data.activeFactoryId === 'number' ? data.activeFactoryId : null,
          activeFactoryName: typeof data.activeFactoryName === 'string' ? data.activeFactoryName : null,
          activeRoleView: typeof data.activeRoleView === 'string' ? data.activeRoleView : null,
        });
        if (recent.length !== ids.length) await persist();
      } catch {
        set({ ...INITIAL_PREFS, scopeKey });
      }
    },

    async setActiveFactory(factoryId, factoryName) {
      set({ activeFactoryId: factoryId, activeFactoryName: factoryName });
      await persist();
    },

    async setActiveRoleView(roleCode) {
      set({ activeRoleView: roleCode });
      await persist();
    },

    async recordRecent(id) {
      const { scopeKey, recent } = get();
      if (!scopeKey || !allowed.has(id) || id === recent[0]) return;
      set({ recent: [id, ...recent.filter((entry) => entry !== id)].slice(0, 4) });
      await persist();
    },

    reset() {
      generation++;
      allowed.clear();
      set({ ...INITIAL_PREFS, scopeKey: null });
    },
  };
});
