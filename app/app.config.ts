/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { ExpoConfig } from 'expo/config';
import { AndroidConfig, withAndroidManifest } from 'expo/config-plugins';

const appEnv = process.env.EXPO_PUBLIC_APP_ENV ?? 'development';
const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';
const otaConfig = createRequire(__filename)('./ota-config.cjs') as {
  androidOTA: (
    appEnv: string,
    env: NodeJS.ProcessEnv,
  ) => { runtimeVersion: string; updates: ExpoConfig['updates'] };
  androidRelease: (
    appEnv: string,
    env: NodeJS.ProcessEnv,
  ) => { baseUrl: string; appSlug: string; metadataUrl: string; defaultApkUrl: string } | null;
};
const { runtimeVersion, updates } = otaConfig.androidOTA(appEnv, process.env);
const release = otaConfig.androidRelease(appEnv, process.env);

// Expo 直接解析动态配置或运行 prebuild 时也同步资源。
const { sync } = createRequire(__filename)('../branding/sync.cjs') as { sync: (targets: string[]) => void };
sync(['app']);
const nativeBrand: {
  name: string;
  iosIcon: string;
  androidForeground: string;
  androidBackgroundColor: string;
  splashImage: string;
  splashBackgroundColor: string;
  splashImageWidth: number;
} = JSON.parse(readFileSync(join(__dirname, 'src/generated/branding/native.json'), 'utf8'));

const config: ExpoConfig = {
  name: nativeBrand.name,
  slug: 'fenchichun',
  version: '0.1.1',
  updates,
  orientation: 'default',
  scheme: 'fenchichun',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    icon: nativeBrand.iosIcon,
    bundleIdentifier: 'com.fenchichun.app',
  },
  android: {
    package: 'wang.ezio.fcc.app',
    versionCode: 4,
    runtimeVersion,
    adaptiveIcon: {
      foregroundImage: nativeBrand.androidForeground,
      backgroundColor: nativeBrand.androidBackgroundColor,
    },
    permissions: ['INTERNET', 'ACCESS_NETWORK_STATE', 'REQUEST_INSTALL_PACKAGES'],
  },
  web: {
    bundler: 'metro',
    output: 'single',
  },
  plugins: [
    'expo-router',
    'expo-dev-client',
    ['expo-splash-screen', {
      image: nativeBrand.splashImage,
      imageWidth: nativeBrand.splashImageWidth,
      backgroundColor: nativeBrand.splashBackgroundColor,
      resizeMode: 'contain',
    }],
    'expo-secure-store',
    'expo-sqlite',
    ['expo-camera', { recordAudioAndroid: false, cameraPermission: false, microphonePermission: false }],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    appEnv,
    apiBaseUrl,
    releaseBaseUrl: release?.baseUrl ?? '',
  },
};

export default withAndroidManifest(config, (config) => {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
  if (appEnv === 'staging') {
    application.$['android:usesCleartextTraffic'] = 'true';
  } else {
    delete application.$['android:usesCleartextTraffic'];
  }
  return config;
});
