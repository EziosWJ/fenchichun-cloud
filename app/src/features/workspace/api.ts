import { useQuery } from '@tanstack/react-query';
import { generateIdempotencyKey, get, put } from '@/services/api';
import { useAuthStore } from '@/stores/auth';
import type { ModuleId, Preferences } from './modules';

const preferencesPath = '/app/me/preferences';
export const workspaceKey = (version: number) => ['workspace', version] as const;
export const preferencesKey = (version: number) => [...workspaceKey(version), 'preferences'] as const;

export function usePreferences() {
  const session = useAuthStore((s) => s.sessionVersion);
  const employee = useAuthStore((s) => s.user?.appIdentity === 'employee');
  return useQuery({
    queryKey: preferencesKey(session),
    queryFn: ({ signal }) => get<Preferences>(preferencesPath, undefined, { signal }),
    enabled: employee,
    retry: false,
  });
}

export const savePreferences = (data: Preferences) =>
  put<Preferences>(preferencesPath, data, { headers: { 'Idempotency-Key': generateIdempotencyKey() } });

export interface QueueItem {
  id: number;
  title: string;
  subtitle: string;
  amountFen?: number;
  siteCode?: string;
}

export interface WorkspaceQueue {
  moduleId: ModuleId;
  available: boolean;
  total: number;
  items: QueueItem[];
}

export const fetchQueues = (signal: AbortSignal) =>
  get<{ queues: WorkspaceQueue[] }>('/app/workspace', undefined, { signal });
