import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ONLINE_API_BASE_URL,
  buildApiPrefixUrl,
  canConfigureServerUrlFor,
  normalizeBaseUrl,
  normalizeReleaseBaseUrl,
  resolveDefaultApiBaseUrl,
  validateApiBaseUrl,
} from '@/config/env';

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

  it('normalizes release base URL per environment', () => {
    expect(normalizeReleaseBaseUrl(' https://fcc.release.jianwang.de/ ', 'production')).toBe(
      'https://fcc.release.jianwang.de',
    );
    expect(normalizeReleaseBaseUrl('http://127.0.0.1:9000/', 'development')).toBe(
      'http://127.0.0.1:9000',
    );
    expect(normalizeReleaseBaseUrl('http://fcc.release.jianwang.de', 'staging')).toBe('');
    expect(normalizeReleaseBaseUrl('https://fcc.release.jianwang.de/sub', 'production')).toBe('');
    expect(normalizeReleaseBaseUrl('https://u@fcc.release.jianwang.de', 'production')).toBe('');
    expect(normalizeReleaseBaseUrl('https://fcc.release.jianwang.de?a=1', 'production')).toBe('');
    expect(normalizeReleaseBaseUrl('   ', 'production')).toBe('');
  });

  it('resolves default API base URL by environment and explicit override', () => {
    expect(resolveDefaultApiBaseUrl('', 'development')).toBe('http://127.0.0.1:8100');
    expect(resolveDefaultApiBaseUrl('  ', 'staging')).toBe(DEFAULT_ONLINE_API_BASE_URL);
    expect(resolveDefaultApiBaseUrl(undefined, 'production')).toBe('https://fcc.admin.ezio.wang');
    expect(resolveDefaultApiBaseUrl('https://fcc.admin.ezio.wang///', 'production')).toBe(
      'https://fcc.admin.ezio.wang',
    );
    expect(resolveDefaultApiBaseUrl('http://192.168.1.100:8100/', 'staging')).toBe(
      'http://192.168.1.100:8100',
    );
  });

  it('uses same-origin URL for non-dev Web builds and falls back safely', () => {
    expect(
      resolveDefaultApiBaseUrl('', 'production', {
        platformOS: 'web',
        webOrigin: 'https://fcc.app.ezio.wang/',
      }),
    ).toBe('https://fcc.app.ezio.wang');
    expect(
      resolveDefaultApiBaseUrl('', 'staging', {
        platformOS: 'web',
        webOrigin: 'https://staging.ezio.wang/',
      }),
    ).toBe('https://staging.ezio.wang');
    expect(
      resolveDefaultApiBaseUrl('', 'development', {
        platformOS: 'web',
        webOrigin: 'https://fcc.app.ezio.wang',
      }),
    ).toBe('http://127.0.0.1:8100');
    expect(
      resolveDefaultApiBaseUrl('https://api.override.example.com/', 'production', {
        platformOS: 'web',
        webOrigin: 'https://fcc.app.ezio.wang',
      }),
    ).toBe('https://api.override.example.com');
    expect(
      resolveDefaultApiBaseUrl(undefined, 'production', {
        platformOS: 'web',
        webOrigin: '',
      }),
    ).toBe(DEFAULT_ONLINE_API_BASE_URL);
  });

  it('allows configuring server URL on native or web development only', () => {
    expect(canConfigureServerUrlFor('production', 'web')).toBe(false);
    expect(canConfigureServerUrlFor('staging', 'web')).toBe(false);
    expect(canConfigureServerUrlFor('development', 'web')).toBe(true);
    expect(canConfigureServerUrlFor('production', 'android')).toBe(true);
    expect(canConfigureServerUrlFor('production', 'ios')).toBe(true);
  });
});
