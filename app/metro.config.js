const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);
// expo-sqlite 的 Web 实现依赖 wa-sqlite 的 .wasm 资源，Metro 默认不识别该扩展名。
config.resolver.assetExts.push('wasm');

// 排除 Android 本地签名口令文件与密钥文件，避免开发模式下 Metro/Babel 将 .local 误解析为模块。
const extraBlockList = [/[/\\]\.env\.android-signing\.local$/, /\.jks$/];
config.resolver.blockList = Array.isArray(config.resolver.blockList)
  ? [...config.resolver.blockList, ...extraBlockList]
  : config.resolver.blockList
    ? [config.resolver.blockList, ...extraBlockList]
    : extraBlockList;

module.exports = withNativeWind(config, { input: './global.css' });
