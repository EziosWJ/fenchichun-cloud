import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react-native';
import { Input, Text } from '@/components/ui';
import {
  FloatingActionDock,
  FormField,
  PageHeader,
  ScreenScaffold,
  SectionCard,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ConfirmDialog, OfflineBanner } from '@/components/feedback';
import { useAuthStore } from '@/stores/auth';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { normalizeApiError } from '@/services/api';
import { changePasswordApi } from './api';
import {
  hasPasswordFieldErrors,
  validateChangePassword,
  type ChangePasswordFieldErrors,
  type ChangePasswordFormValues,
} from './password';

const EMPTY_FORM: ChangePasswordFormValues = {
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
};

export default function ChangePasswordScreen() {
  const router = useRouter();
  const { isOffline } = useNetworkStatus();
  const [values, setValues] = useState<ChangePasswordFormValues>(EMPTY_FORM);
  const [errors, setErrors] = useState<ChangePasswordFieldErrors>({});
  const [submitError, setSubmitError] = useState('');

  const dirty = Boolean(values.oldPassword || values.newPassword || values.confirmPassword);
  const { requestLeave, confirmDialogProps } = useUnsavedChangesGuard({
    dirty,
    onLeave: () => safeBack(router),
  });

  const mutation = useMutation({
    mutationFn: changePasswordApi,
    onSuccess: () => {
      setValues(EMPTY_FORM);
      setErrors({});
      setSubmitError('');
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

  const handleFieldBlur = (field: keyof ChangePasswordFormValues) => {
    if (!values[field]) return;
    const fieldError = validateChangePassword(values)[field];
    if (fieldError) {
      setErrors((current) => ({ ...current, [field]: fieldError }));
    }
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
    <ScreenScaffold
      scroll
      maxWidth="form"
      footerStyle="dock"
      contentClassName="gap-3 pt-3"
      header={<PageHeader variant="sticky" bordered title="账号安全" onBack={requestLeave} />}
      banner={isOffline ? <OfflineBanner message="离线，修改密码需联网" /> : null}
      footer={
        <FloatingActionDock
          primary={{
            label: '保存新密码',
            icon: 'check',
            disabled: isOffline || mutation.isPending,
            loading: mutation.isPending,
            onPress: handleSubmit,
          }}
        />
      }
    >
      <SectionCard title="修改密码" icon={ShieldCheck}>
        <View className="gap-4">
          {submitError ? (
            <View className="rounded-xl bg-danger-subtle px-3.5 py-3">
              <Text variant="body-sm" tone="danger">
                {submitError}
              </Text>
            </View>
          ) : null}

          <FormField label="当前密码" required error={errors.oldPassword}>
            <Input
              appearance="filled"
              placeholder="请输入当前登录密码"
              isPassword
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              returnKeyType="next"
              value={values.oldPassword}
              invalid={Boolean(errors.oldPassword)}
              onChangeText={(value) => updateField('oldPassword', value)}
              onBlur={() => handleFieldBlur('oldPassword')}
            />
          </FormField>

          <FormField label="新密码" required error={errors.newPassword}>
            <Input
              appearance="filled"
              placeholder="6–50 个字符"
              isPassword
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              returnKeyType="next"
              value={values.newPassword}
              invalid={Boolean(errors.newPassword)}
              onChangeText={(value) => updateField('newPassword', value)}
              onBlur={() => handleFieldBlur('newPassword')}
            />
          </FormField>

          <FormField label="确认新密码" required error={errors.confirmPassword}>
            <Input
              appearance="filled"
              placeholder="请再次输入新密码"
              isPassword
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              returnKeyType="done"
              value={values.confirmPassword}
              invalid={Boolean(errors.confirmPassword)}
              onChangeText={(value) => updateField('confirmPassword', value)}
              onBlur={() => handleFieldBlur('confirmPassword')}
              onSubmitEditing={handleSubmit}
            />
          </FormField>

          <Text variant="caption" tone="secondary">
            修改成功后需重新登录
          </Text>
        </View>
      </SectionCard>

      <ConfirmDialog {...confirmDialogProps} />
    </ScreenScaffold>
  );
}
