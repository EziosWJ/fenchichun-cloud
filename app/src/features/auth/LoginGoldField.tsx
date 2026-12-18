import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  Text as RNText,
  View,
  type TextInputProps,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Eye, EyeOff, Lock, User } from 'lucide-react-native';

import { LOGIN_ART_COLORS as C } from '@/design-system';

interface LoginGoldFieldProps {
  id: string;
  label: string;
  icon: 'user' | 'password';
  value: string;
  onChangeText: (text: string) => void;
  onBlur?: () => void;
  onFocus?: () => void;
  onSubmitEditing?: () => void;
  returnKeyType?: TextInputProps['returnKeyType'];
  placeholder?: string;
  accessibilityLabel: string;
  error?: string;
  scale: number;
}

export function LoginGoldField({
  id,
  label,
  icon,
  value,
  onChangeText,
  onBlur,
  onFocus,
  onSubmitEditing,
  returnKeyType,
  placeholder,
  accessibilityLabel,
  error,
  scale,
}: LoginGoldFieldProps) {
  const [passwordHidden, setPasswordHidden] = useState(true);
  const s = (v: number) => v * scale;
  const fieldHeight = s(46);
  const Icon = icon === 'password' ? Lock : User;

  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          marginBottom: s(2),
          marginLeft: s(2),
        }}
      >
        <RNText
          maxFontSizeMultiplier={1.3}
          style={{
            color: C.gold,
            fontSize: s(13),
            fontWeight: '500',
            letterSpacing: s(0.3),
          }}
        >
          {label}
        </RNText>
        <RNText
          maxFontSizeMultiplier={1.3}
          style={{ color: C.gold, fontSize: s(13), marginLeft: s(4) }}
        >
          *
        </RNText>
      </View>

      <View
        style={{
          height: fieldHeight,
          borderRadius: fieldHeight / 2,
          backgroundColor: C.fieldFillBottom,
          shadowColor: C.fieldGlow,
          shadowOpacity: 0.32,
          shadowRadius: s(7),
          shadowOffset: { width: 0, height: 0 },
          elevation: 5,
        }}
      >
        <View
          style={{
            flex: 1,
            borderRadius: fieldHeight / 2,
            borderWidth: 1,
            borderColor: C.fieldBorder,
            backgroundColor: C.fieldFillBottom,
            overflow: 'hidden',
          }}
        >
          <Svg
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            width="100%"
            height="100%"
          >
            <Defs>
              <LinearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="100%">
                <Stop offset="0" stopColor={C.fieldFillTop} stopOpacity="0.96" />
                <Stop offset="1" stopColor={C.fieldFillBottom} stopOpacity="0.96" />
              </LinearGradient>
              <LinearGradient id={`${id}-glow`} x1="0" y1="0" x2="100%" y2="0">
                <Stop offset="0" stopColor={C.fieldGlow} stopOpacity="0" />
                <Stop offset="0.32" stopColor={C.fieldGlow} stopOpacity="0.4" />
                <Stop offset="0.5" stopColor={C.goldBright} stopOpacity="0.95" />
                <Stop offset="0.68" stopColor={C.fieldGlow} stopOpacity="0.4" />
                <Stop offset="1" stopColor={C.fieldGlow} stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id}-fill)`} />
            <Rect x="0" y="0" width="100%" height={s(1.5)} fill={`url(#${id}-glow)`} />
            <Rect
              x="0"
              y={fieldHeight - s(1.5)}
              width="100%"
              height={s(1.5)}
              fill={`url(#${id}-glow)`}
            />
          </Svg>

          <View
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: s(16),
            }}
          >
            <View
              style={{
                width: s(20),
                height: s(20),
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Icon size={s(20)} color={C.gold} strokeWidth={1.8} />
            </View>
            <TextInput
              accessibilityLabel={accessibilityLabel}
              value={value}
              onChangeText={onChangeText}
              onBlur={onBlur}
              onFocus={onFocus}
              onSubmitEditing={onSubmitEditing}
              returnKeyType={returnKeyType}
              placeholder={placeholder}
              placeholderTextColor={C.placeholder}
              selectionColor={C.goldBright}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={icon === 'password' ? passwordHidden : false}
              allowFontScaling
              maxFontSizeMultiplier={1.3}
              style={{
                flex: 1,
                flexShrink: 1,
                minWidth: 0,
                marginLeft: s(10),
                paddingHorizontal: 0,
                paddingVertical: 0,
                color: C.text,
                fontSize: s(14.5),
                includeFontPadding: false,
              }}
            />
            {icon === 'password' ? (
              <Pressable
                onPress={() => setPasswordHidden((hidden) => !hidden)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={passwordHidden ? '显示密码' : '隐藏密码'}
                style={{
                  paddingLeft: s(8),
                  paddingVertical: s(4),
                  flexShrink: 0,
                }}
              >
                {passwordHidden ? (
                  <EyeOff size={s(20)} color={C.gold} strokeWidth={1.8} />
                ) : (
                  <Eye size={s(20)} color={C.gold} strokeWidth={1.8} />
                )}
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      {error ? (
        <RNText
          maxFontSizeMultiplier={1.3}
          style={{
            color: C.dangerText,
            fontSize: s(11),
            marginTop: s(4),
            marginLeft: s(6),
          }}
        >
          {error}
        </RNText>
      ) : null}
    </View>
  );
}