import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBreakpoint, useThemeColors } from '@/design-system';

/**
 * 统一主导航样式配置（Phase 1 底部 Tab，预留 Medium/Expanded 适配扩展）
 */
export function useAppTabBarOptions() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { isCompact } = useBreakpoint();

  return {
    headerShown: false,
    tabBarActiveTintColor: colors.brandText,
    tabBarInactiveTintColor: colors.foregroundSecondary,
    tabBarStyle: {
      backgroundColor: colors.surface,
      borderTopColor: colors.border,
      height: (isCompact ? 64 : 68) + insets.bottom,
      paddingBottom: Math.max(insets.bottom, 10),
      paddingTop: 6,
    },
    tabBarLabelStyle: {
      fontSize: 12,
      fontWeight: '600' as const,
      lineHeight: 16,
      marginTop: 2,
    },
    tabBarAllowFontScaling: true,
    tabBarItemStyle: {
      minHeight: 48,
    },
  };
}
