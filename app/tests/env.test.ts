import { describe, expect, it, vi } from 'vitest';
import { buildApiPrefixUrl, normalizeBaseUrl, validateApiBaseUrl } from '@/config/env';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '0.1.0', extra: {} } },
}));

describe('config/env', () => {
  it('normalizes trailing slashes', () => {
    expect(normalizeBaseUrl(' http://192.168.1.10:8100/// ')).toBe('http://192.168.1.10:8100');
    expect(buildApiPrefixUrl('http://192.168.1.10:8100/')).toBe('http://192.168.1.10:8100/api/v1');
  });

  it('allows http in development and requires https in production', () => {
    expect(validateApiBaseUrl('http://192.168.1.10:8100', 'development').valid).toBe(true);
    const prodHttp = validateApiBaseUrl('http://192.168.1.10:8100', 'production');
    expect(prodHttp.valid).toBe(false);
    expect(prodHttp.error).toContain('HTTPS');

    expect(validateApiBaseUrl('https://api.fenchichun.com', 'production').valid).toBe(true);
  });

  it('rejects invalid URLs', () => {
    expect(validateApiBaseUrl('', 'development').valid).toBe(false);
    expect(validateApiBaseUrl('not-a-url', 'development').valid).toBe(false);
    expect(validateApiBaseUrl('ftp://example.com', 'development').valid).toBe(false);
  });
});
