import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Text } from '@/components/ui';
import { BottomSheetModal } from '@/components/shared';
import { useAuthStore } from '@/stores/auth';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { normalizeApiError } from '@/services/api';
import { changePasswordApi } from './api';
import {
  hasPasswordFieldErrors,
  validateChangePassword,
  type ChangePasswordFieldErrors,
  type ChangePasswordFormValues,
} from './password';

export interface ChangePasswordSheetProps {
  visible: boolean;
  onClose: () => void;
}

const EMPTY_FORM: ChangePasswordFormValues = {
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
};

export function ChangePasswordSheet({ visible, onClose }: ChangePasswordSheetProps) {
  const { isOffline } = useNetworkStatus();
  const [values, setValues] = useState<ChangePasswordFormValues>(EMPTY_FORM);
  const [errors, setErrors] = useState<ChangePasswordFieldErrors>({});
  const [submitError, setSubmitError] = useState('');

  const resetForm = () => {
    setValues(EMPTY_FORM);
    setErrors({});
    setSubmitError('');
  };

  const mutation = useMutation({
    mutationFn: changePasswordApi,
    onSuccess: () => {
      resetForm();
      onClose();
      void useAuthStore.getState().signOut('密码已修改，请重新登录');
    },
    onError: (error) => {
      const message = normalizeApiError(error).message;
      if (message.includes('旧密码')) {
        setErrors((current) => ({
          ...current,
          oldPassword: '当前密码不正确，请重新输入',
        }));
        return;
      }
      if (message.includes('新密码')) {
        setErrors((current) => ({ ...current, newPassword: message }));
        return;
      }
      setSubmitError(message);
    },
  });

  const updateField = (field: keyof ChangePasswordFormValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setSubmitError('');
  };

  const handleClose = () => {
    if (mutation.isPending) return;
    resetForm();
    onClose();
  };

  const handleSubmit = () => {
    if (isOffline || mutation.isPending) return;
    const nextErrors = validateChangePassword(values);
    setErrors(nextErrors);
    setSubmitError('');
    if (hasPasswordFieldErrors(nextErrors)) return;
    mutation.mutate({
      oldPassword: values.oldPassword,
      newPassword: values.newPassword,
    });
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="修改密码"
      subtitle="验证当前密码后设置新密码"
      onClose={handleClose}
    >
      <View className="gap-4 pb-4">
        {submitError ? (
          <View className="rounded-xl border border-danger-border bg-danger-subtle px-3.5 py-3">
            <Text variant="body-sm" tone="danger">
              {submitError}
            </Text>
          </View>
        ) : null}

        <Input
          label="当前密码"
          placeholder="请输入当前登录密码"
          isPassword
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          returnKeyType="next"
          value={values.oldPassword}
          error={errors.oldPassword}
          onChangeText={(value) => updateField('oldPassword', value)}
        />

        <Input
          label="新密码"
          placeholder="6–50 个字符"
          isPassword
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          returnKeyType="next"
          value={values.newPassword}
          error={errors.newPassword}
          onChangeText={(value) => updateField('newPassword', value)}
        />

        <Input
          label="确认新密码"
          placeholder="请再次输入新密码"
          isPassword
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          returnKeyType="done"
          value={values.confirmPassword}
          error={errors.confirmPassword}
          onChangeText={(value) => updateField('confirmPassword', value)}
          onSubmitEditing={handleSubmit}
        />

        <Text variant="caption" tone="secondary">
          修改成功后需重新登录。
        </Text>

        <View className="flex-row gap-3">
          <Button
            label="取消"
            variant="secondary"
            className="flex-1"
            disabled={mutation.isPending}
            onPress={handleClose}
          />
          <Button
            label="保存新密码"
            disabled={isOffline}
            className="flex-1"
            loading={mutation.isPending}
            onPress={handleSubmit}
          />
        </View>
      </View>
    </BottomSheetModal>
  );
}
