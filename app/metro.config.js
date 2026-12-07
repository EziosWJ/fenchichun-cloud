const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);
// expo-sqlite 的 Web 实现依赖 wa-sqlite 的 .wasm 资源，Metro 默认不识别该扩展名。
config.resolver.assetExts.push('wasm');

module.exports = withNativeWind(config, { input: './global.css' });
