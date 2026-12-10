export interface ChangePasswordFormValues {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface ChangePasswordFieldErrors {
  oldPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
}

export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 50;

/** 后端按 Unicode 字符数校验长度，这里保持同一口径。 */
export function countPasswordCharacters(value: string): number {
  return [...value].length;
}

export function validateChangePassword(
  values: ChangePasswordFormValues,
): ChangePasswordFieldErrors {
  const errors: ChangePasswordFieldErrors = {};

  if (!values.oldPassword.trim()) {
    errors.oldPassword = '请输入当前密码';
  }

  const newPasswordLength = countPasswordCharacters(values.newPassword);
  if (!values.newPassword) {
    errors.newPassword = '请输入新密码';
  } else if (
    newPasswordLength < PASSWORD_MIN_LENGTH ||
    newPasswordLength > PASSWORD_MAX_LENGTH
  ) {
    errors.newPassword = `新密码长度为 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 个字符`;
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = '请再次输入新密码';
  } else if (values.confirmPassword !== values.newPassword) {
    errors.confirmPassword = '两次输入的新密码不一致';
  }

  return errors;
}

export function hasPasswordFieldErrors(errors: ChangePasswordFieldErrors): boolean {
  return Object.values(errors).some(Boolean);
}
