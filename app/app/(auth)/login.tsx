import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text as RNText,
  useWindowDimensions,
  type ScrollViewInstance,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Settings, ShieldCheck } from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg';

import { LOGIN_ART_COLORS as C } from '@/design-system';
import { Button, Input, Text } from '@/components/ui';
import { toast } from '@/components/feedback';
import { FormField } from '@/components/shared';
import { brand } from '@/generated/branding/brand';
import { env } from '@/config/env';
import { LoginGoldButton } from '@/features/auth/LoginGoldButton';
import { LoginGoldField } from '@/features/auth/LoginGoldField';
import { loginFormSchema, type LoginFormValues } from '@/features/auth/schema';
import { normalizeApiError } from '@/services/api';
import { kvStorage } from '@/services/storage';
import { useAuthStore } from '@/stores/auth';

const LAST_USERNAME_KEY = 'fenchichun.auth.lastUsername.v1';
const REMEMBER_ACCOUNT_KEY = 'fenchichun.auth.rememberAccount.v1';

const LOGIN_BG = require('../../assets/login/login-bg.png') as number;
const LOGIN_LOGO = require('../../assets/login/login-logo.png') as number;

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const scale = Math.min(windowWidth / 375, 1.15);
  const s = (v: number) => v * scale;
  const signIn = useAuthStore((state) => state.signIn);
  const serverUrl = useAuthStore((state) => state.serverUrl);
  const setServerUrl = useAuthStore((state) => state.setServerUrl);
  const notice = useAuthStore((state) => state.notice);
  const clearNotice = useAuthStore((state) => state.clearNotice);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [serverPanelOpen, setServerPanelOpen] = useState(false);
  const [serverDraft, setServerDraft] = useState(serverUrl);
  const [serverError, setServerError] = useState<string | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [focusedField, setFocusedField] = useState<'username' | 'password' | null>(null);
  const [rememberAccount, setRememberAccount] = useState(true);
  const scrollRef = useRef<ScrollViewInstance>(null);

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
    void Promise.all([
      kvStorage.getItem(LAST_USERNAME_KEY),
      kvStorage.getItem(REMEMBER_ACCOUNT_KEY),
    ]).then(([saved, remember]) => {
      if (!active) return;
      if (saved) {
        setValue('username', saved);
      }
      if (remember === '0') {
        setRememberAccount(false);
      }
    });
    return () => {
      active = false;
    };
  }, [setValue]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSubscription = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSubscription = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!keyboardVisible || !focusedField) return;
    const timer = setTimeout(() => {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }, 150);
    return () => clearTimeout(timer);
  }, [focusedField, keyboardVisible]);

  const onSubmit = async (values: LoginFormValues) => {
    if (isSubmitting) return;
    Keyboard.dismiss();
    setSubmitError(null);
    clearNotice();
    try {
      await signIn(values);
      if (rememberAccount) {
        await kvStorage.setItem(LAST_USERNAME_KEY, values.username.trim());
      } else {
        await kvStorage.removeItem(LAST_USERNAME_KEY);
      }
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

  const handleToggleRemember = () => {
    const next = !rememberAccount;
    setRememberAccount(next);
    void kvStorage.setItem(REMEMBER_ACCOUNT_KEY, next ? '1' : '0');
    if (!next) {
      void kvStorage.removeItem(LAST_USERNAME_KEY);
    }
  };

  const handleForgotPassword = () => {
    toast.info('忘记密码', '请联系管理员重置登录密码');
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <StatusBar style="light" />
      <LoginLayout
        insetsTop={insets.top}
        insetsBottom={insets.bottom}
        scale={scale}
        keyboardVisible={keyboardVisible}
        scrollRef={scrollRef}
      >
        <View
          style={{
            alignItems: 'center',
            display: keyboardVisible ? 'none' : 'flex',
          }}
        >
          <Image
            source={LOGIN_LOGO}
            style={{ width: s(102), height: s(81) }}
            resizeMode="contain"
            accessible
            accessibilityLabel={brand.brandName}
          />
          <View style={{ marginTop: s(18), alignItems: 'center' }}>
            <LoginGoldTitle scale={scale} />
          </View>
          <RNText
            maxFontSizeMultiplier={1.3}
            style={{
              marginTop: s(0),
              color: C.subtitle,
              fontSize: s(13),
              fontWeight: '500',
              letterSpacing: s(0.6),
            }}
          >
            汾池春酒业数字化智能管理平台
          </RNText>
        </View>

        {notice ? (
          <View
            style={{
              marginTop: s(14),
              borderRadius: s(14),
              borderWidth: 1,
              borderColor: C.warningBorder,
              backgroundColor: C.warningBackground,
              paddingHorizontal: s(14),
              paddingVertical: s(10),
            }}
          >
            <RNText
              maxFontSizeMultiplier={1.3}
              style={{ color: C.warningText, fontSize: s(12) }}
            >
              {notice}
            </RNText>
          </View>
        ) : null}

        {submitError ? (
          <View
            accessibilityRole="alert"
            style={{
              marginTop: s(14),
              borderRadius: s(14),
              borderWidth: 1,
              borderColor: C.dangerBorder,
              backgroundColor: C.dangerBackground,
              paddingHorizontal: s(14),
              paddingVertical: s(10),
            }}
          >
            <RNText
              maxFontSizeMultiplier={1.3}
              style={{ color: C.dangerText, fontSize: s(12) }}
            >
              {submitError}
            </RNText>
          </View>
        ) : null}

        <View style={{ marginTop: s(18), gap: s(10) }}>
          <Controller
            control={control}
            name="username"
            render={({ field: { onChange, onBlur, value } }) => (
              <LoginGoldField
                id="login-account"
                label="账号"
                icon="user"
                value={value}
                onChangeText={(text) => {
                  if (submitError) setSubmitError(null);
                  onChange(text);
                }}
                onBlur={onBlur}
                onFocus={() => setFocusedField('username')}
                returnKeyType="next"
                placeholder="请输入账号"
                accessibilityLabel="账号"
                error={errors.username?.message}
                scale={scale}
              />
            )}
          />

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <LoginGoldField
                id="login-password"
                label="登录密码"
                icon="password"
                value={value}
                onChangeText={(text) => {
                  if (submitError) setSubmitError(null);
                  onChange(text);
                }}
                onBlur={onBlur}
                onFocus={() => setFocusedField('password')}
                onSubmitEditing={() => {
                  void handleSubmit(onSubmit)();
                }}
                returnKeyType="done"
                placeholder="请输入密码"
                accessibilityLabel="登录密码"
                error={errors.password?.message}
                scale={scale}
              />
            )}
          />
        </View>

        <View
          style={{
            marginTop: s(6),
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Pressable
            onPress={handleToggleRemember}
            hitSlop={8}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: rememberAccount }}
            accessibilityLabel="记住账号"
            style={{ flexDirection: 'row', alignItems: 'center' }}
          >
            <View
              style={{
                width: s(14),
                height: s(14),
                borderRadius: s(7),
                borderWidth: 1,
                borderColor: C.gold,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: rememberAccount ? C.goldSoft : 'transparent',
                shadowColor: C.goldBright,
                shadowOpacity: rememberAccount ? 0.75 : 0,
                shadowRadius: s(5),
                shadowOffset: { width: 0, height: 0 },
                elevation: rememberAccount ? 4 : 0,
              }}
            >
              {rememberAccount ? (
                <View
                  style={{
                    width: s(6),
                    height: s(6),
                    borderRadius: s(3),
                    backgroundColor: C.goldBright,
                  }}
                />
              ) : null}
            </View>
            <RNText
              maxFontSizeMultiplier={1.3}
              style={{ marginLeft: s(8), color: C.remember, fontSize: s(13) }}
            >
              记住账号
            </RNText>
          </Pressable>

          <Pressable
            onPress={handleForgotPassword}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="忘记密码"
          >
            <RNText
              maxFontSizeMultiplier={1.3}
              style={{ color: C.gold, fontSize: s(13) }}
            >
              忘记密码?
            </RNText>
          </Pressable>
        </View>

        <View style={{ marginTop: s(20) }}>
          <LoginGoldButton
            label="登 录"
            accessibilityLabel="登录"
            loading={isSubmitting}
            disabled={isSubmitting}
            onPress={() => {
              void handleSubmit(onSubmit)();
            }}
            scale={scale}
          />
        </View>

        <View style={{ flexGrow: 1, minHeight: s(keyboardVisible ? 24 : 44) }} />

        {env.canConfigureServerUrl ? (
          <View style={{ alignItems: 'center' }}>
            <Pressable
              onPress={handleOpenServerModal}
              disabled={isSubmitting}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="服务器设置"
              android_ripple={{ color: C.panelBorder, borderless: false }}
              style={{
                height: s(36),
                minWidth: s(124),
                paddingHorizontal: s(18),
                borderRadius: 999,
                borderWidth: 1,
                borderColor: C.panelBorder,
                backgroundColor: C.panel,
                overflow: 'hidden',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: isSubmitting ? 0.5 : 1,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Settings size={s(15)} color={C.goldSoft} strokeWidth={1.8} />
                <RNText
                  maxFontSizeMultiplier={1.3}
                  style={{
                    marginLeft: s(6),
                    color: C.goldSoft,
                    fontSize: s(13),
                    fontWeight: '500',
                  }}
                >
                  服务器设置
                </RNText>
              </View>
            </Pressable>
          </View>
        ) : null}

        <View
          style={{
            marginTop: s(16),
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ShieldCheck size={s(12)} color={C.footer} strokeWidth={1.6} />
          <RNText
            maxFontSizeMultiplier={1.3}
            style={{
              marginLeft: s(4),
              color: C.footer,
              fontSize: s(11),
            }}
          >
            安全加密登录 · 版本 v{env.appVersion}
          </RNText>
        </View>
      </LoginLayout>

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

interface LoginLayoutProps {
  insetsTop: number;
  insetsBottom: number;
  scale: number;
  keyboardVisible: boolean;
  scrollRef: React.RefObject<ScrollViewInstance | null>;
  children: React.ReactNode;
}

function LoginLayout({
  insetsTop,
  insetsBottom,
  scale,
  keyboardVisible,
  scrollRef,
  children,
}: LoginLayoutProps) {
  const s = (v: number) => v * scale;
  return (
    <View style={{ flex: 1 }}>
      <Image
        source={LOGIN_BG}
        resizeMode="cover"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: '100%',
          height: '100%',
        }}
      />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={{ flexGrow: 1, alignItems: 'center' }}>
            <View
              style={{
                flexGrow: 1,
                width: '100%',
                maxWidth: s(375),
                paddingTop: keyboardVisible ? s(16) : insetsTop + s(52),
                paddingBottom: Math.max(insetsBottom, s(10)),
                paddingHorizontal: s(20),
              }}
            >
              {children}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function LoginGoldTitle({ scale }: { scale: number }) {
  const s = (v: number) => v * scale;
  return (
    <Svg width={s(220)} height={s(40)} viewBox="0 0 220 40">
      <Defs>
        <LinearGradient id="login-title-gold" x1="0" y1="0" x2="0" y2="100%">
          <Stop offset="0" stopColor={C.goldBright} />
          <Stop offset="0.4" stopColor={C.goldSoft} />
          <Stop offset="0.68" stopColor={C.goldBright} />
          <Stop offset="1" stopColor={C.goldDeep} />
        </LinearGradient>
      </Defs>
      <SvgText
        x="110"
        y="32"
        textAnchor="middle"
        fontFamily={Platform.OS === 'ios' ? 'Songti SC' : 'serif'}
        fontSize="29"
        fontWeight="500"
        letterSpacing="1.5"
        fill="url(#login-title-gold)"
      >
        欢迎登录
      </SvgText>
    </Svg>
  );
}