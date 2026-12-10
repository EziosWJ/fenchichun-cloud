import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, Server, User } from 'lucide-react-native';
import { isDriverWeb } from '@/config/deploy';
import { env } from '@/config/env';
import { useThemeColors } from '@/design-system';
import { Button, Card, Input, Text } from '@/components/ui';
import { FormField, PageContainer } from '@/components/shared';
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
    setSubmitError(null);
    clearNotice();
    try {
      await signIn(values);
      await kvStorage.setItem(LAST_USERNAME_KEY, values.username.trim());
    } catch (error) {
      setSubmitError(normalizeApiError(error).message);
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
    <View className="flex-1 bg-background">
      <StatusBar style="light" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView
          className="flex-1"
          contentContainerClassName="flex-grow"
          bounces={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* 深蓝沉浸品牌头区 */}
          <View className="relative overflow-hidden bg-brand pb-14">
            <View
              pointerEvents="none"
              className="absolute -right-12 -top-10 h-44 w-44 rounded-full bg-brand-foreground/5"
            />
            <View
              pointerEvents="none"
              className="absolute -left-16 bottom-0 h-36 w-36 rounded-full border border-brand-foreground/10"
            />

            <SafeAreaView edges={['top']}>
              <PageContainer maxWidth="form" className="pt-3">
                <View className="flex-row justify-end">
                  {!isDriverWeb ? (
                    <Pressable
                      onPress={handleOpenServerModal}
                      accessibilityRole="button"
                      accessibilityLabel="打开服务器地址设置"
                      className="min-h-[36px] flex-row items-center gap-1.5 rounded-full bg-brand-foreground/15 px-3 py-1.5 active:bg-brand-foreground/25"
                    >
                      <Server size={14} color={colors.brandForeground} />
                      <Text variant="caption" tone="brand-foreground" className="font-medium">
                        服务设置
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                <View className="mb-2 mt-6">
                  <View className="flex-row items-center gap-4">
                    <View className="h-14 w-14 items-center justify-center rounded-2xl border border-brand-foreground/25 bg-brand-foreground/15">
                      <Text variant="title-lg" tone="brand-foreground" className="font-bold">
                        汾
                      </Text>
                    </View>
                    <View className="flex-1">
                      <Text
                        variant="caption"
                        className="font-semibold tracking-widest text-brand-foreground/80"
                      >
                        汾池春酒业
                      </Text>
                      <Text variant="title-lg" tone="brand-foreground" className="mt-0.5 font-bold">
                        移动工作台
                      </Text>
                    </View>
                  </View>
                  <Text variant="body-sm" className="mt-3 text-brand-foreground/80">
                    {isDriverWeb
                      ? '酒糟过磅 · 无需下载 App，手机浏览器直接使用'
                      : '厂区作业、过磅台账与费用审批，一个账号通行'}
                  </Text>
                </View>
              </PageContainer>
            </SafeAreaView>
          </View>

          {/* 上浮白色登录卡 */}
          <PageContainer maxWidth="form" className="-mt-8 flex-1 pb-6">
            <Card className="gap-4 rounded-2xl p-5">
              <View className="mb-1">
                <Text variant="title-sm" className="font-semibold">
                  {isDriverWeb ? '酒糟客户登录' : '员工登录'}
                </Text>
                <Text variant="caption" tone="secondary" className="mt-1">
                  {isDriverWeb
                    ? '请使用酒糟过磅账号和密码登录'
                    : '请使用公司分配的员工账号和密码'}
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
                <View className="rounded-xl border border-danger-border bg-danger-subtle px-4 py-3">
                  <Text variant="body-sm" tone="danger" className="font-medium">
                    {submitError}
                  </Text>
                </View>
              ) : null}

              <Controller
                control={control}
                name="username"
                render={({ field: { onChange, onBlur, value } }) => (
                  <FormField label="员工账号" required error={errors.username?.message}>
                    <Input
                      placeholder="请输入账号"
                      autoCapitalize="none"
                      autoCorrect={false}
                      returnKeyType="next"
                      leftSlot={<User size={18} color={colors.foregroundTertiary} />}
                      onBlur={onBlur}
                      onChangeText={onChange}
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
                      placeholder="请输入密码"
                      isPassword
                      returnKeyType="done"
                      leftSlot={<Lock size={18} color={colors.foregroundTertiary} />}
                      onSubmitEditing={() => {
                        void handleSubmit(onSubmit)();
                      }}
                      onBlur={onBlur}
                      onChangeText={onChange}
                      value={value}
                      error={errors.password?.message ? ' ' : undefined}
                    />
                  </FormField>
                )}
              />

              <Button
                label="登录工作台"
                loading={isSubmitting}
                onPress={() => {
                  void handleSubmit(onSubmit)();
                }}
                className="mt-1"
              />

              <Text variant="caption" tone="tertiary" className="pt-1 text-center">
                忘记密码或开通岗位权限，请联系信息科管理员
              </Text>
            </Card>

            <SafeAreaView edges={['bottom']} className="mt-auto items-center pt-8">
              <Text variant="caption" tone="tertiary">
                {isDriverWeb
                  ? `汾池春酒业 · 酒糟过磅网页版 · v${env.appVersion}`
                  : `汾池春酒业 · 内部办公系统 · v${env.appVersion}`}
              </Text>
            </SafeAreaView>
          </PageContainer>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* 服务器地址配置弹窗 */}
      <Modal
        visible={serverPanelOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setServerPanelOpen(false)}
      >
        <View className="flex-1 items-center justify-center bg-foreground/40 px-4">
          <View className="w-full max-w-form rounded-2xl border border-border bg-surface-elevated p-5">
            <Text variant="title-sm" className="font-semibold">
              服务器地址设置
            </Text>
            <Text variant="body-sm" tone="secondary" className="mt-1">
              真机调试请填写电脑局域网 IP；切换服务器会自动清理旧会话。
            </Text>

            <View className="mt-4">
              <FormField label="后端服务地址" error={serverError ?? undefined}>
                <Input
                  placeholder="例如 http://192.168.1.100:8100"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={serverDraft}
                  onChangeText={setServerDraft}
                />
              </FormField>
            </View>

            <View className="mt-5 flex-row gap-3">
              <View className="flex-1">
                <Button
                  label="取消"
                  variant="secondary"
                  onPress={() => setServerPanelOpen(false)}
                />
              </View>
              <View className="flex-1">
                <Button label="保存配置" variant="primary" onPress={handleSaveServer} />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
