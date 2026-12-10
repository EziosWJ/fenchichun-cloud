import { describe, expect, it } from 'vitest';
import {
  countPasswordCharacters,
  hasPasswordFieldErrors,
  validateChangePassword,
} from '@/features/auth/password';

describe('features/auth/password', () => {
  it('requires all password fields', () => {
    const errors = validateChangePassword({
      oldPassword: '',
      newPassword: '',
      confirmPassword: '',
    });

    expect(errors).toEqual({
      oldPassword: '请输入当前密码',
      newPassword: '请输入新密码',
      confirmPassword: '请再次输入新密码',
    });
    expect(hasPasswordFieldErrors(errors)).toBe(true);
  });

  it('enforces the backend 6-50 character rule by Unicode characters', () => {
    expect(
      validateChangePassword({
        oldPassword: 'old-pass',
        newPassword: '12345',
        confirmPassword: '12345',
      }),
    ).toMatchObject({ newPassword: '新密码长度为 6–50 个字符' });

    expect(
      validateChangePassword({
        oldPassword: 'old-pass',
        newPassword: '密'.repeat(6),
        confirmPassword: '密'.repeat(6),
      }),
    ).toEqual({});

    expect(countPasswordCharacters('密'.repeat(6))).toBe(6);
  });

  it('rejects mismatched confirmation', () => {
    const errors = validateChangePassword({
      oldPassword: 'old-pass',
      newPassword: 'new-pass-1',
      confirmPassword: 'new-pass-2',
    });

    expect(errors).toEqual({ confirmPassword: '两次输入的新密码不一致' });
    expect(hasPasswordFieldErrors(errors)).toBe(true);
  });

  it('accepts a valid form', () => {
    const errors = validateChangePassword({
      oldPassword: 'old-pass',
      newPassword: 'new-pass-1',
      confirmPassword: 'new-pass-1',
    });

    expect(errors).toEqual({});
    expect(hasPasswordFieldErrors(errors)).toBe(false);
  });
});
