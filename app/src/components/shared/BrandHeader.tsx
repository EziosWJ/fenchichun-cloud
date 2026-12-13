import React from 'react';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useBreakpoint, useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';

export function BrandHeader({
  title,
  subtitle,
  right,
  children,
}: React.PropsWithChildren<{
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
}>) {
  const { isCompact, isMedium } = useBreakpoint();
  const c = useThemeColors();
  return (
    <View
      className={
        isCompact
          ? '-mx-4 overflow-hidden px-5 pt-3 pb-8'
          : isMedium
            ? '-mx-6 overflow-hidden px-6 pt-3 pb-8'
            : '-mx-8 overflow-hidden px-8 pt-3 pb-8'
      }
      style={{ backgroundColor: c.navy }}
    >
      <View
        pointerEvents="none"
        className="absolute inset-0"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="sky" x2="100%" y2="50%">
              <Stop stopColor={c.heroStart} offset="0" />
              <Stop stopColor={c.heroEnd} offset="1" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#sky)" />
        </Svg>
        <Svg
          width="70%"
          height="100%"
          viewBox="0 0 300 156"
          preserveAspectRatio="xMaxYMax meet"
          style={{ position: 'absolute', right: 0, bottom: 0, opacity: 0.53 }}
          fill="none"
          stroke={c.champagne}
          strokeWidth={0.85}
        >
          <Path
            fill={c.landscape}
            stroke="none"
            d="M0 156L74 112 98 116 158 72 187 84 233 46 300 74V156Z"
          />
          <Path
            stroke={c.ridge}
            d="M0 156L74 112 98 116 158 72 187 84 233 46 300 74M55 156L148 105 164 107 213 78 241 88 300 57"
          />
          <Circle cx="215" cy="43" r="22" />
          <Path d="M122 137L181 119H292L300 122M147 130V108L172 97H240L266 108V144M147 108H266L240 97 215 108V145M147 111H266M155 112V126M165 112V123M175 112V121M185 112V119M210 111V120M226 111V136M256 111V141M239 111V139M170 96V75H213V96M167 75H218L192 61 167 75M173 79H210M177 82V94M187 82V94M197 82V94M207 82V94M192 61V55M269 144V83L285 77 301 83V147M269 87H301M269 91H301M276 93V143M294 93V148M50 151Q153 105 300 150M78 152Q184 116 300 155M135 154Q220 124 310 163" />
        </Svg>
      </View>
      <View className="flex-row items-center gap-3">
        <View className="flex-1 gap-1">
          {title && (
            <Text variant="title" className="font-bold" style={{ color: c.onNavy }}>
              {title}
            </Text>
          )}
          {subtitle && (
            <Text variant="body-sm" style={{ color: c.onNavySecondary }}>
              {subtitle}
            </Text>
          )}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

export function LeadAction({
  label,
  value,
  action,
  onPress,
}: {
  label: string;
  value?: string;
  action: string;
  onPress: () => void;
}) {
  const c = useThemeColors();
  return (
    <View className="mt-6 gap-1">
      <Text variant="body-sm" style={{ color: c.onNavySecondary }}>
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        className="flex-row flex-wrap items-center justify-between gap-2 active:opacity-75"
      >
        {value && (
          <Text variant="display" className="font-semibold" tabular style={{ color: c.onNavy }}>
            {value}
          </Text>
        )}
        <View
          className="flex-row items-center justify-center min-h-12 px-4 rounded-xl gap-1"
          style={{ backgroundColor: c.champagne }}
        >
          <Text variant="body-strong" style={{ color: c.navy }}>
            {action}
          </Text>
          <ChevronRight color={c.navy} size={16} />
        </View>
      </Pressable>
    </View>
  );
}
