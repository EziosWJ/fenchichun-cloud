import React, { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, User } from 'lucide-react-native';

import { brand } from '@/generated/branding/brand';
import { useThemeColors } from '@/design-system';
import { Button, Card, Input, Text } from '@/components/ui';
import { toast } from '@/components/feedback';
import { BrandLogo, FormField, PageContainer } from '@/components/shared';
import { env } from '@/config/env';
import { loginFormSchema, type LoginFormValues } from '@/features/auth/schema';
import { normalizeApiError } from '@/services/api';
import { kvStorage } from '@/services/storage';
import { useAuthStore } from '@/stores/auth';

const LAST_USERNAME_KEY = 'fenchichun.auth.lastUsername.v1';

export default function LoginScreen() {
  const colors = useThemeColors();
  const signIn = useAuthStore((state) => state.signIn);
  const serverUrl = useAuthStore((state) => state.serverUrl);
  const setServerUrl = useAuthStore((state) => state.setServerUrl);
  const notice = useAuthStore((state) => state.notice);
  const clearNotice = useAuthStore((state) => state.clearNotice);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [serverPanelOpen, setServerPanelOpen] = useState(false);
  const [serverDraft, setServerDraft] = useState(serverUrl);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      username: '',
      password: '',
    },
  });

  useEffect(() => {
    let active = true;
    void kvStorage.getItem(LAST_USERNAME_KEY).then((saved) => {
      if (active && saved) {
        setValue('username', saved);
      }
    });
    return () => {
      active = false;
    };
  }, [setValue]);

  const onSubmit = async (values: LoginFormValues) => {
    if (isSubmitting) return;
    Keyboard.dismiss();
    setSubmitError(null);
    clearNotice();
    try {
      await signIn(values);
      await kvStorage.setItem(LAST_USERNAME_KEY, values.username.trim());
    } catch (error) {
      const normalized = normalizeApiError(error);
      if (normalized.kind === 'canceled') return;
      setSubmitError(normalized.message);
      toast.error('登录失败', normalized.message);
    }
  };

  const handleOpenServerModal = () => {
    setServerDraft(serverUrl);
    setServerError(null);
    setServerPanelOpen(true);
  };

  const handleSaveServer = async () => {
    setServerError(null);
    const res = await setServerUrl(serverDraft);
    if (!res.ok) {
      setServerError(res.error ?? '服务器地址无效');
      return;
    }
    setServerPanelOpen(false);
  };

  return (
    <View className="flex-1" style={{ backgroundColor: colors.navy }}>
      <StatusBar style="light" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
        <ScrollView
          className="flex-1"
          contentContainerClassName="flex-grow justify-center"
          bounces={false}
          keyboardShouldPersistTaps="handled"
        >
          <SafeAreaView edges={['top', 'bottom']}>
            <PageContainer maxWidth="form" className="py-8">
              <View className="items-center gap-3 mb-6">
                <View className="rounded-3xl overflow-hidden">
                  <BrandLogo placement="app.login" background="dark" decorative />
                </View>
                <Text
                  variant="title-lg"
                  className="font-bold tracking-widest"
                  style={{ color: colors.onNavy }}
                >
                  {brand.brandName}
                </Text>
              </View>
              <Card className="gap-4 rounded-2xl p-5">
                <View className="mb-1">
                  <Text variant="title-sm" className="font-semibold">
                    账号登录
                  </Text>
                </View>

                {notice ? (
                  <View className="rounded-xl border border-warning-border bg-warning-subtle px-4 py-3">
                    <Text variant="body-sm" tone="warning" className="font-medium">
                      {notice}
                    </Text>
                  </View>
                ) : null}

                {submitError ? (
                  <View
                    accessibilityRole="alert"
                    className="rounded-xl border border-danger-border bg-danger-subtle px-4 py-3"
                  >
                    <Text variant="body-sm" tone="danger" className="font-medium">
                      {submitError}
                    </Text>
                  </View>
                ) : null}

                <Controller
                  control={control}
                  name="username"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <FormField label="账号" required error={errors.username?.message}>
                      <Input
                        accessibilityLabel="账号"
                        placeholder="请输入账号"
                        autoCapitalize="none"
                        autoCorrect={false}
                        returnKeyType="next"
                        leftSlot={<User size={18} color={colors.foregroundTertiary} />}
                        onBlur={onBlur}
                        onChangeText={(text) => {
                          if (submitError) setSubmitError(null);
                          onChange(text);
                        }}
                        value={value}
                        error={errors.username?.message ? ' ' : undefined}
                      />
                    </FormField>
                  )}
                />

                <Controller
                  control={control}
                  name="password"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <FormField label="登录密码" required error={errors.password?.message}>
                      <Input
                        accessibilityLabel="登录密码"
                        placeholder="请输入密码"
                        isPassword
                        returnKeyType="done"
                        leftSlot={<Lock size={18} color={colors.foregroundTertiary} />}
                        onSubmitEditing={() => {
                          void handleSubmit(onSubmit)();
                        }}
                        onBlur={onBlur}
                        onChangeText={(text) => {
                          if (submitError) setSubmitError(null);
                          onChange(text);
                        }}
                        value={value}
                        error={errors.password?.message ? ' ' : undefined}
                      />
                    </FormField>
                  )}
                />

                <Button
                  label="登录"
                  loading={isSubmitting}
                  onPress={() => {
                    void handleSubmit(onSubmit)();
                  }}
                  className="mt-1"
                />

                {env.canConfigureServerUrl ? (
                  <Button
                    variant="ghost"
                    label="服务器设置"
                    disabled={isSubmitting}
                    onPress={handleOpenServerModal}
                  />
                ) : null}
              </Card>
            </PageContainer>
          </SafeAreaView>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* 服务器地址配置弹窗 */}
      {env.canConfigureServerUrl ? (
        <Modal
          visible={serverPanelOpen}
          transparent
          animationType="none"
          onRequestClose={() => setServerPanelOpen(false)}
        >
          <View className="flex-1 items-center justify-center bg-foreground/40 px-4">
            <View className="w-full max-w-form rounded-2xl border border-border bg-surface-elevated p-5">
              <Text variant="title-sm" className="font-semibold">
                服务器地址设置
              </Text>
              <Text variant="body-sm" tone="secondary" className="mt-1">
                切换服务器会自动清理旧会话。
              </Text>

              <View className="mt-4">
                <FormField label="后端服务地址" error={serverError ?? undefined}>
                  <Input
                    placeholder={
                      env.appEnv === 'development'
                        ? '例如 http://192.168.1.100:8100'
                        : '例如 https://fcc.admin.ezio.wang'
                    }
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={serverDraft}
                    onChangeText={setServerDraft}
                  />
                </FormField>
              </View>

              <View className="mt-5 flex-row gap-3">
                <View className="flex-1">
                  <Button label="取消" variant="secondary" onPress={() => setServerPanelOpen(false)} />
                </View>
                <View className="flex-1">
                  <Button label="保存配置" variant="primary" onPress={handleSaveServer} />
                </View>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}
