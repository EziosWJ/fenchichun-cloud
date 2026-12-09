import type { ExpoConfig } from 'expo/config';
import { AndroidConfig, withAndroidManifest } from 'expo/config-plugins';

const appEnv = process.env.EXPO_PUBLIC_APP_ENV ?? 'development';
const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';

const config: ExpoConfig = {
  name: '汾池春',
  slug: 'fenchichun',
  version: '0.1.0',
  orientation: 'default',
  scheme: 'fenchichun',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.fenchichun.app',
  },
  android: {
    package: 'wang.ezio.fcc.app',
    versionCode: 2,
    permissions: ['INTERNET', 'ACCESS_NETWORK_STATE'],
  },
  web: {
    bundler: 'metro',
    output: 'single',
  },
  plugins: [
    'expo-router',
    'expo-dev-client',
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
