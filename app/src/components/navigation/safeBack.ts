import type { Href } from 'expo-router';
import { useAuthStore } from '@/stores/auth';

export interface BackRouter {
  canGoBack: () => boolean;
  back: () => void;
  replace: (href: Href) => void;
}

export function defaultBackFallback(
  appIdentity = useAuthStore.getState().user?.appIdentity,
): Href {
  if (appIdentity === 'customer') return '/(customer)/home';
  if (appIdentity === 'employee') return '/(tabs)';
  return '/(auth)/login';
}

export function safeBack(router: BackRouter, fallback?: Href): void {
  if (router.canGoBack()) {
    router.back();
    return;
  }
  router.replace(fallback ?? defaultBackFallback());
}
