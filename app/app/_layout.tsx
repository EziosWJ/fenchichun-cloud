import { useReducedMotion } from 'react-native-reanimated';
import '../global.css';
import React, { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { Stack, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider, focusManager, onlineManager } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useTheme } from '@/design-system';
import { ErrorBoundary, LoadingState, ToastProvider } from '@/components/feedback';
import { ScreenScaffold } from '@/components/shared';
import { queryClient } from '@/lib/query';
import { logger } from '@/services/logger';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';

import NetInfo from '@react-native-community/netinfo';
import { Button, Text } from '@/components/ui';
import { canOpenPath, moduleForPath } from '@/features/workspace/modules';
import { useWorkspaceStore } from '@/stores/workspace';
import { useMessageEvents } from '@/features/messages/useMessageEvents';
import { useUpdatesBridge } from '@/features/updates/useUpdatesBridge';
import { AppUpdateGate } from '@/features/updates/AppUpdateGate';

const businessPaths = [
  'business/koji-stats',
  'business/other-materials',
  'business/wood-chips',
  'finance/accounts/[id]',
  'finance/accounts/index',
  'customer-settlement',
  'finance/approvals',
  'finance/cashier',
  'finance/contracts/[id]',
  'finance/dashboard',
  'finance/distiller-grains',
  'finance/expense-form',
  'finance/grain-settlement-confirm',
  'finance/grain-settlement-confirm/[id]',
  'finance/grain-settlement-form',
  'finance/grain-settlement-pricing',
  'finance/grain-settlement-records',
  'finance/invoice-scan',
  'finance/requests',
  'finance/requests/[id]',
  'finance/unbilled',
  'grain-intake/exit-check',
  'grain-intake/flow',
  'grain-intake/lab',
  'grain-intake/register',
  'grain-intake/trips/[id]',
  'weighbridge/records',
];

function RootNavigator() {
  useMessageEvents();
  useUpdatesBridge();
  const reduceMotion = useReducedMotion();
  const { isDark, colors } = useTheme();
  const { status, restrictedKind, user, notice, signOut, refreshContext, sessionVersion } =
    useAuthStore();
  const [slowHydratingVersion, setSlowHydratingVersion] = useState<number | null>(null);
  const slowHydrating = status === 'hydrating' && slowHydratingVersion === sessionVersion;
  const path = useSegments().join('/');
  const employee = user?.appIdentity === 'employee';
  const customer = user?.appIdentity === 'customer';
  useEffect(() => {
    if (status !== 'hydrating') return;
    const timer = setTimeout(() => setSlowHydratingVersion(sessionVersion), 5_000);
    return () => clearTimeout(timer);
  }, [status, sessionVersion]);
  useEffect(() => {
    if (!employee || !user.moduleIds) return;
    const id = moduleForPath(path, user.moduleIds);
    if (id) void useWorkspaceStore.getState().recordRecent(id);
  }, [employee, user, path]);
  useEffect(() => {
    let connected = onlineManager.isOnline();
    let active = AppState.currentState === 'active';
    const resume = async () => {
      await useAuthStore.getState().revalidateContext();
      if (active && connected) {
        onlineManager.setOnline(true);
        focusManager.setFocused(true);
        if (useAuthStore.getState().status === 'authenticated') {
          await queryClient.invalidateQueries({ type: 'active' });
        }
      }
    };
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = state.isConnected !== false && state.isInternetReachable !== false;
      if (online === connected) return;
      connected = online;
      if (online && active) void resume();
      else onlineManager.setOnline(online);
    });
    const subscription = AppState.addEventListener('change', (state) => {
      active = state === 'active';
      if (active && connected) void resume();
      else focusManager.setFocused(active);
    });
    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, []);
  if (status === 'hydrating')
    return (
      <>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ScreenScaffold
          maxWidth="form"
          edges={['top', 'bottom']}
          contentClassName="gap-4"
          manageStatusBar={false}
        >
          <LoadingState message="正在恢复登录状态…" />
          {slowHydrating ? (
            <View className="pb-6">
              <Button variant="outline" label="重新登录" onPress={() => void signOut()} />
            </View>
          ) : null}
        </ScreenScaffold>
      </>
    );
  if (status === 'restricted')
    return (
      <>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ScreenScaffold
          maxWidth="form"
          edges={['top', 'bottom']}
          contentClassName="gap-4 justify-center"
          manageStatusBar={false}
        >
          <Text variant="title">
            {restrictedKind === 'recoverable' ? '恢复登录失败' : '暂时无法进入'}
          </Text>
          <Text>{notice}</Text>
          <Button label="重试" onPress={() => void refreshContext()} />
          <Button variant="outline" label="退出登录" onPress={() => void signOut()} />
        </ScreenScaffold>
      </>
    );
  const modules = user?.moduleIds ?? [];
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        key={status === 'unauthenticated' ? 'unauthenticated' : `session-${sessionVersion}`}
        screenOptions={{
          animation: reduceMotion ? 'none' : 'default',
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Protected guard={status === 'unauthenticated'}>
          <Stack.Screen name="(auth)/login" />
        </Stack.Protected>
        <Stack.Protected guard={employee}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="favorites" />
          <Stack.Screen name="queue" />
          <Stack.Screen name="account/diagnostics" />
        </Stack.Protected>
        <Stack.Protected guard={employee && modules.includes('finance-requests')}>
          <Stack.Screen name="account/drafts" />
        </Stack.Protected>
        <Stack.Protected guard={customer}>
          <Stack.Screen name="(customer)" />
          <Stack.Screen name="customer-bills" />
          <Stack.Screen name="customer-payment-detail" />
        </Stack.Protected>
        <Stack.Protected guard={employee || customer}>
          <Stack.Screen name="messages" />
          <Stack.Screen name="account/profile" />
          <Stack.Screen name="account/change-password" />
          <Stack.Screen name="account/appearance" />
          <Stack.Screen name="account/about" />
        </Stack.Protected>
        <Stack.Protected guard={customer || (employee && modules.includes('grain-settlement'))}>
          <Stack.Screen name="finance/grain-settlement" />
        </Stack.Protected>
        {businessPaths.map((path) => (
          <Stack.Protected key={path} guard={employee && canOpenPath(path, modules)}>
            <Stack.Screen name={path} />
          </Stack.Protected>
        ))}
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const hydrateAuth = useAuthStore((state) => state.hydrate);
  const preference = useThemeStore((state) => state.preference);
  const hydrateTheme = useThemeStore((state) => state.hydrate);
  const setPreference = useThemeStore((state) => state.setPreference);

  useEffect(() => {
    void Promise.all([hydrateAuth(), hydrateTheme()]);
  }, [hydrateAuth, hydrateTheme]);

  return (
    <SafeAreaProvider>
      <ThemeProvider
        preference={preference}
        onPreferenceChange={(next) => {
          void setPreference(next);
        }}
      >
        <ErrorBoundary
          onError={(error) => {
            logger.fatal('ui.errorBoundary', 'Uncaught render error', {
              context: { error },
            });
          }}
        >
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <AppUpdateGate>
                <RootNavigator />
              </AppUpdateGate>
            </ToastProvider>
          </QueryClientProvider>
        </ErrorBoundary>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
