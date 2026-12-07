import { create } from 'zustand';
import { kvStorage } from '@/services/storage';

export interface WorkspaceScope {
  serverUrl: string;
  userId: number;
}

export interface WorkspacePreferences {
  activeFactoryId: number | null;
  activeFactoryName: string | null;
  activeRoleView: string | null;
}

interface WorkspaceState extends WorkspacePreferences {
  scopeKey: string | null;
  loadForScope: (scope: WorkspaceScope) => Promise<void>;
  setActiveFactory: (factoryId: number | null, factoryName: string | null) => Promise<void>;
  setActiveRoleView: (roleCode: string | null) => Promise<void>;
  reset: () => void;
}

function buildScopeKey(scope: WorkspaceScope): string {
  return `fenchichun.workspace.v1:${scope.serverUrl}:${scope.userId}`;
}

const INITIAL_PREFS: WorkspacePreferences = {
  activeFactoryId: null,
  activeFactoryName: null,
  activeRoleView: null,
};

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  ...INITIAL_PREFS,
  scopeKey: null,

  async loadForScope(scope) {
    const scopeKey = buildScopeKey(scope);
    const raw = await kvStorage.getItem(scopeKey);
    if (!raw) {
      set({ ...INITIAL_PREFS, scopeKey });
      return;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
      set({
        scopeKey,
        activeFactoryId: typeof parsed.activeFactoryId === 'number' ? parsed.activeFactoryId : null,
        activeFactoryName: typeof parsed.activeFactoryName === 'string' ? parsed.activeFactoryName : null,
        activeRoleView: typeof parsed.activeRoleView === 'string' ? parsed.activeRoleView : null,
      });
    } catch {
      set({ ...INITIAL_PREFS, scopeKey });
    }
  },

  async setActiveFactory(factoryId, factoryName) {
    const { scopeKey, activeRoleView } = get();
    set({ activeFactoryId: factoryId, activeFactoryName: factoryName });
    if (scopeKey) {
      await kvStorage.setItem(
        scopeKey,
        JSON.stringify({
          activeFactoryId: factoryId,
          activeFactoryName: factoryName,
          activeRoleView,
        }),
      );
    }
  },

  async setActiveRoleView(roleCode) {
    const { scopeKey, activeFactoryId, activeFactoryName } = get();
    set({ activeRoleView: roleCode });
    if (scopeKey) {
      await kvStorage.setItem(
        scopeKey,
        JSON.stringify({
          activeFactoryId,
          activeFactoryName,
          activeRoleView: roleCode,
        }),
      );
    }
  },

  reset() {
    set({ ...INITIAL_PREFS, scopeKey: null });
  },
}));
