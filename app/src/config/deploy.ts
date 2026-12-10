/**
 * 司机 Web 端构建开关。
 * 构建命令设置 EXPO_PUBLIC_DEPLOY_TARGET=driver 后，只允许酒糟账号登录并直达过磅页。
 */
export const isDriverWeb = process.env.EXPO_PUBLIC_DEPLOY_TARGET === 'driver';
