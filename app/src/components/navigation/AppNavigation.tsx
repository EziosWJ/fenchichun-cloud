import React, { useMemo } from 'react';
import type { LucideIcon } from 'lucide-react-native';
import { View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBreakpoint, useThemeColors } from '@/design-system';

/**
 * 统一主导航样式配置（Phase 1 底部 Tab，预留 Medium/Expanded 适配扩展）
 */
export function useAppTabBarOptions() {
  const { fontScale } = useWindowDimensions();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { isCompact } = useBreakpoint();

  return useMemo(
    () => ({
      headerShown: false,
      tabBarActiveTintColor: colors.brandText,
      tabBarInactiveTintColor: colors.foregroundSecondary,
      tabBarStyle: {
        backgroundColor: colors.surface,
        borderTopColor: colors.border,
        height: (isCompact ? 68 : 72) + insets.bottom + Math.ceil(Math.max(0, fontScale - 1) * 18),
        paddingBottom: Math.max(insets.bottom, 4),
        paddingTop: 2,
      },
      tabBarLabelStyle: {
        fontSize: 12,
        fontWeight: '600' as const,
        lineHeight: 16,
        marginTop: 2,
      },
      tabBarHideOnKeyboard: true,
      tabBarAllowFontScaling: true,
      tabBarItemStyle: {
        minHeight: 48,
      },
    }),
    [colors, fontScale, insets.bottom, isCompact],
  );
}

export function tabIcon(Icon: LucideIcon) {
  return function TabIcon({ focused }: { focused: boolean }) {
    const colors = useThemeColors();
    const color = focused ? colors.brandText : colors.foregroundSecondary;
    return (
      <View
        className={
          focused
            ? 'rounded-full w-12 h-7 items-center justify-center bg-brand-subtle'
            : 'items-center justify-center'
        }
      >
        <Icon size={22} color={color} strokeWidth={focused ? 2.4 : 1.8} />
      </View>
    );
  };
}
