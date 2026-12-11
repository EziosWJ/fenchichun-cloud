import '../global.css';
import React, { useEffect, useRef } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useTheme } from '@/design-system';
import { ErrorBoundary, LoadingState, ToastProvider } from '@/components/feedback';
import { ScreenScaffold } from '@/components/shared';
import { isDriverWeb } from '@/config/deploy';
import { queryClient } from '@/lib/query';
import { logger } from '@/services/logger';
import { isOutboundOnlyUser } from '@/services/permissions';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';

function AuthNavigationGate({ children }: { children: React.ReactNode }) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const signOut = useAuthStore((state) => state.signOut);
  const segments = useSegments();
  const router = useRouter();
  const rejectedDriverRef = useRef(false);

  useEffect(() => {
    if (status === 'hydrating') return;
    const inAuthGroup = segments[0] === '(auth)';

    if (isDriverWeb) {
      if (status === 'unauthenticated') {
        rejectedDriverRef.current = false;
        if (!inAuthGroup) {
          router.replace('/(auth)/login');
        }
        return;
      }

      const hasOutboundRole = !!user?.roles.some(
        (role) => role.roleCode.toUpperCase() === 'GRAIN_OUT',
      );
      if (!hasOutboundRole) {
        if (!rejectedDriverRef.current) {
          rejectedDriverRef.current = true;
          void signOut('此入口仅供酒糟司机账号使用');
        }
        return;
      }

      rejectedDriverRef.current = false;
      if (segments[0] !== 'outbound-weigh') {
        router.replace('/outbound-weigh');
      }
      return;
    }

    const outboundOnly = isOutboundOnlyUser(user);
    if (status === 'unauthenticated' && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (status === 'authenticated' && outboundOnly && segments[0] !== 'outbound-weigh') {
      router.replace('/outbound-weigh');
    } else if (status === 'authenticated' && !outboundOnly && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [status, user, segments, router, signOut]);

  if (status === 'hydrating') {
    return (
      <ScreenScaffold>
        <LoadingState message="正在恢复登录状态..." />
      </ScreenScaffold>
    );
  }

  return <>{children}</>;
}

function RootNavigator() {
  const { isDark, colors } = useTheme();

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AuthNavigationGate>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
          }}
        >
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="weighbridge/records" />
          <Stack.Screen name="finance/expense-form" />
          <Stack.Screen name="finance/distiller-grains" />
          <Stack.Screen name="business/wood-chips" />
          <Stack.Screen name="business/other-materials" />
          <Stack.Screen name="business/koji-stats" />
          <Stack.Screen name="grain-intake/flow" />
          <Stack.Screen name="grain-intake/exit-check" />
          <Stack.Screen name="outbound-weigh" />
        </Stack>
      </AuthNavigationGate>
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
              <RootNavigator />
            </ToastProvider>
          </QueryClientProvider>
        </ErrorBoundary>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
