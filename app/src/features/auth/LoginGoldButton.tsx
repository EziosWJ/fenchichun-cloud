import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { LOGIN_ART_COLORS as C } from '@/design-system';

interface LoginGoldButtonProps {
  label: string;
  accessibilityLabel: string;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
  scale: number;
}

export function LoginGoldButton({
  label,
  accessibilityLabel,
  loading = false,
  disabled = false,
  onPress,
  scale,
}: LoginGoldButtonProps) {
  const s = (v: number) => v * scale;
  const height = s(56);
  const [pressed, setPressed] = useState(false);
  const blocked = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: blocked, busy: loading }}
      disabled={blocked}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={{
        height,
        borderRadius: height / 2,
        backgroundColor: C.panel,
        opacity: disabled ? 0.5 : pressed ? 0.86 : 1,
        shadowColor: C.goldBright,
        shadowOpacity: 0.38,
        shadowRadius: s(8),
        shadowOffset: { width: 0, height: s(1) },
        elevation: 7,
      }}
    >
      <View
        style={{
          flex: 1,
          borderRadius: height / 2,
          borderWidth: s(1),
          borderColor: C.goldSoft,
          padding: s(2),
          backgroundColor: C.panel,
        }}
      >
        <View
          style={{
            flex: 1,
            borderRadius: height / 2,
            overflow: 'hidden',
            backgroundColor: C.goldSoft,
          }}
        >
          <Svg
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            width="100%"
            height="100%"
          >
            <Defs>
              <LinearGradient id="login-primary-button" x1="0" y1="0" x2="100%" y2="0">
                <Stop offset="0" stopColor={C.goldDeep} />
                <Stop offset="0.2" stopColor={C.goldSoft} />
                <Stop offset="0.5" stopColor={C.goldBright} />
                <Stop offset="0.8" stopColor={C.goldSoft} />
                <Stop offset="1" stopColor={C.goldDeep} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#login-primary-button)" />
          </Svg>
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderRadius: height / 2,
              borderWidth: s(1.2),
              borderColor: C.goldBright,
              margin: s(1),
              opacity: 0.9,
            }}
          />
          <View
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {loading ? (
              <ActivityIndicator
                size="small"
                color={C.ink}
                style={{ marginRight: s(8) }}
              />
            ) : null}
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                color: C.ink,
                fontSize: s(19),
                fontWeight: '700',
                letterSpacing: s(1),
              }}
            >
              {label}
            </Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}