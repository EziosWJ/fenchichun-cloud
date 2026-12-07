import { describe, expect, it, vi } from 'vitest';
import { redactSensitiveData } from '@/services/logger/redact';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

describe('services/logger/redact', () => {
  it('redacts sensitive fields recursively while preserving safe metadata', () => {
    const input = {
      username: 'admin',
      password: 'secret-password',
      nested: {
        tokenValue: 'Bearer abc',
        plateNumber: '晋A12345',
        requestId: 'fcc-123',
      },
      items: [{ phone: '13800138000', status: 'ok' }],
    };

    const output = redactSensitiveData(input) as typeof input;
    expect(output.username).toBe('admin');
    expect(output.password).toBe('[REDACTED]');
    expect(output.nested.tokenValue).toBe('[REDACTED]');
    expect(output.nested.plateNumber).toBe('[REDACTED]');
    expect(output.nested.requestId).toBe('fcc-123');
    expect(output.items[0]?.phone).toBe('[REDACTED]');
    expect(output.items[0]?.status).toBe('ok');
  });
});
