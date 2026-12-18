import { describe, expect, it, vi } from 'vitest';
import { defaultBackFallback, safeBack } from '@/components/navigation/safeBack';

const authState = vi.hoisted<{ user: { appIdentity?: string } | null }>(() => ({
  user: null,
}));

vi.mock('@/stores/auth', () => ({
  useAuthStore: {
    getState: () => authState,
  },
}));

describe('safeBack', () => {
  it('navigates back when navigation stack has history', () => {
    const back = vi.fn();
    const replace = vi.fn();
    safeBack({ canGoBack: () => true, back, replace }, '/finance/grain-settlement-confirm');
    expect(back).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('replaces with explicit fallback when stack cannot go back', () => {
    const back = vi.fn();
    const replace = vi.fn();
    safeBack({ canGoBack: () => false, back, replace }, '/finance/grain-settlement-confirm');
    expect(back).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith('/finance/grain-settlement-confirm');
  });

  it('falls back to the current identity home when stack is empty and no fallback is given', () => {
    const back = vi.fn();
    const replace = vi.fn();
    authState.user = { appIdentity: 'employee' };
    safeBack({ canGoBack: () => false, back, replace });
    expect(replace).toHaveBeenLastCalledWith('/(tabs)');

    authState.user = { appIdentity: 'customer' };
    safeBack({ canGoBack: () => false, back, replace });
    expect(replace).toHaveBeenLastCalledWith('/(customer)/home');

    authState.user = null;
    safeBack({ canGoBack: () => false, back, replace });
    expect(replace).toHaveBeenLastCalledWith('/(auth)/login');
  });

  it('resolves identity-based default fallback routes', () => {
    expect(defaultBackFallback('employee')).toBe('/(tabs)');
    expect(defaultBackFallback('customer')).toBe('/(customer)/home');
    expect(defaultBackFallback(undefined)).toBe('/(auth)/login');
  });
});
