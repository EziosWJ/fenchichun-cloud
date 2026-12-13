import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { Platform, useColorScheme as useRNColorScheme } from 'react-native';
import { useColorScheme as useNativeWindColorScheme } from 'nativewind';
import {
  getThemeColors,
  LIGHT_COLORS,
  type ResolvedColorScheme,
  type ThemeColors,
} from '../tokens/colors';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface ThemeContextValue {
  preference: ThemePreference;
  resolvedScheme: ResolvedColorScheme;
  isDark: boolean;
  colors: ThemeColors;
  setPreference: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  preference: 'system',
  resolvedScheme: 'light',
  isDark: false,
  colors: LIGHT_COLORS,
  setPreference: () => {},
});

export interface ThemeProviderProps {
  preference: ThemePreference;
  onPreferenceChange: (preference: ThemePreference) => void;
  children: React.ReactNode;
}

export function ThemeProvider({ preference, onPreferenceChange, children }: ThemeProviderProps) {
  const systemScheme = useRNColorScheme();
  const { colorScheme: nwColorScheme, setColorScheme } = useNativeWindColorScheme();

  useEffect(() => {
    setColorScheme(
      Platform.OS === 'web' && preference === 'system'
        ? systemScheme === 'dark'
          ? 'dark'
          : 'light'
        : preference,
    );
  }, [preference, setColorScheme, systemScheme]);

  const resolvedScheme: ResolvedColorScheme =
    preference === 'system'
      ? (nwColorScheme ?? (systemScheme === 'dark' ? 'dark' : 'light'))
      : preference;

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      resolvedScheme,
      isDark: resolvedScheme === 'dark',
      colors: getThemeColors(resolvedScheme),
      setPreference: onPreferenceChange,
    }),
    [preference, resolvedScheme, onPreferenceChange],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export function useThemeColors(): ThemeColors {
  return useContext(ThemeContext).colors;
}
