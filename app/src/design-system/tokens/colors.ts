/**
 * 汾池春移动端运行时语义色板（与 global.css 100% 同步）
 * 仅用于原生属性（StatusBar、ActivityIndicator、TabBar、图标颜色等），
 * 样式布局请统一使用 NativeWind 语义类名。
 */

export type ResolvedColorScheme = 'light' | 'dark';

export interface ThemeColors {
  moduleFinance: string;
  moduleSite: string;
  moduleSettlement: string;
  moduleStats: string;
  navy: string;
  champagne: string;
  onNavy: string;
  onNavySecondary: string;
  heroStart: string;
  heroEnd: string;
  landscape: string;
  ridge: string;
  background: string;
  surface: string;
  surfaceSecondary: string;
  surfaceElevated: string;
  paper: string;
  paperForeground: string;
  paperBorder: string;
  foreground: string;
  foregroundSecondary: string;
  foregroundTertiary: string;
  border: string;
  borderStrong: string;
  brand: string;
  brandPressed: string;
  brandSubtle: string;
  brandForeground: string;
  brandText: string;
  success: string;
  successSubtle: string;
  successForeground: string;
  successBorder: string;
  warning: string;
  warningSubtle: string;
  warningForeground: string;
  warningBorder: string;
  danger: string;
  dangerPressed: string;
  dangerSubtle: string;
  dangerForeground: string;
  dangerBorder: string;
  info: string;
  infoSubtle: string;
  infoForeground: string;
  infoBorder: string;
  offline: string;
  offlineSubtle: string;
  offlineForeground: string;
  offlineBorder: string;
  disabled: string;
  disabledForeground: string;
  disabledBorder: string;
}

export const LIGHT_COLORS: ThemeColors = {
  moduleFinance: '#326AC8',
  moduleSite: '#138270',
  moduleSettlement: '#B16A18',
  moduleStats: '#7656C2',
  navy: '#0B192D',
  champagne: '#F3D28D',
  onNavy: '#FFFFFF',
  onNavySecondary: '#C6D5E3',
  heroStart: '#0C233E',
  heroEnd: '#153B5B',
  landscape: '#264967',
  ridge: '#66839A',
  background: '#F6F5F2',
  surface: '#FFFFFF',
  surfaceSecondary: '#EFECE6',
  surfaceElevated: '#FFFFFF',
  paper: '#FFFFFF',
  paperForeground: '#111111',
  paperBorder: '#111111',
  foreground: '#17202E',
  foregroundSecondary: '#525C6B',
  foregroundTertiary: '#7A828F',
  border: '#E5E2DC',
  borderStrong: '#B8B4AC',
  brand: '#1B4965',
  brandPressed: '#14384E',
  brandSubtle: '#E8F0F5',
  brandForeground: '#FFFFFF',
  brandText: '#1B4965',
  success: '#107C10',
  successSubtle: '#F1FAF1',
  successForeground: '#0E700E',
  successBorder: '#9FD89F',
  warning: '#BC4B09',
  warningSubtle: '#FFF9F5',
  warningForeground: '#8A3707',
  warningBorder: '#FDCFB4',
  danger: '#C50F1F',
  dangerPressed: '#A40D1A',
  dangerSubtle: '#FDF3F4',
  dangerForeground: '#B10E1C',
  dangerBorder: '#EEACB2',
  info: '#1B4965',
  infoSubtle: '#E8F0F5',
  infoForeground: '#14384E',
  infoBorder: '#B3CDDE',
  offline: '#616161',
  offlineSubtle: '#F0F0F0',
  offlineForeground: '#424242',
  offlineBorder: '#D1D1D1',
  disabled: '#EFECE6',
  disabledForeground: '#9C9A94',
  disabledBorder: '#E5E2DC',
};

export const DARK_COLORS: ThemeColors = {
  moduleFinance: '#91BEFF',
  moduleSite: '#6FD6BF',
  moduleSettlement: '#FFBE74',
  moduleStats: '#C3ABFF',
  navy: '#0B192D',
  champagne: '#F3D28D',
  onNavy: '#FFFFFF',
  onNavySecondary: '#C6D5E3',
  heroStart: '#0C233E',
  heroEnd: '#153B5B',
  landscape: '#264967',
  ridge: '#66839A',
  background: '#141413',
  surface: '#1E1E1C',
  surfaceSecondary: '#2A2926',
  surfaceElevated: '#33322E',
  paper: '#FFFFFF',
  paperForeground: '#111111',
  paperBorder: '#111111',
  foreground: '#F5F5F5',
  foregroundSecondary: '#CCCCCC',
  foregroundTertiary: '#A3A3A3',
  border: '#3B3A36',
  borderStrong: '#66645E',
  brand: '#1E5678',
  brandPressed: '#174460',
  brandSubtle: '#182A38',
  brandForeground: '#FFFFFF',
  brandText: '#6CB4E4',
  success: '#54B054',
  successSubtle: '#132E15',
  successForeground: '#9FD89F',
  successBorder: '#2E6B2E',
  warning: '#F79F5F',
  warningSubtle: '#3B1F0C',
  warningForeground: '#FDCFB4',
  warningBorder: '#8A3707',
  danger: '#C50F1F',
  dangerPressed: '#A40D1A',
  dangerSubtle: '#3B1014',
  dangerForeground: '#F87171',
  dangerBorder: '#B91C1C',
  info: '#6CB4E4',
  infoSubtle: '#182A38',
  infoForeground: '#B8DAF2',
  infoBorder: '#235473',
  offline: '#ADADAD',
  offlineSubtle: '#2E2E2E',
  offlineForeground: '#D6D6D6',
  offlineBorder: '#525252',
  disabled: '#2A2926',
  disabledForeground: '#76746E',
  disabledBorder: '#3B3A36',
};

export function getThemeColors(scheme: ResolvedColorScheme): ThemeColors {
  return scheme === 'dark' ? DARK_COLORS : LIGHT_COLORS;
}

/** 登录页固定深色品牌视觉使用的装饰色，不随 Light / Dark 主题切换。 */
export const LOGIN_ART_COLORS = {
  background: '#081221',
  gold: '#C9A466',
  goldBright: '#F6D98F',
  goldSoft: '#D9B36A',
  goldDeep: '#B57E2A',
  text: '#F5F4EF',
  subtitle: '#D5DCE7',
  remember: '#E7E3DA',
  placeholder: '#8A98AC',
  fieldFillTop: '#1E3651',
  fieldFillBottom: '#172A41',
  fieldBorder: '#4C7391',
  fieldGlow: '#E8C57C',
  panel: '#1A2B3E',
  panelBorder: '#5C6976',
  warningBackground: '#2A2113',
  warningBorder: '#7A5B2B',
  warningText: '#F1D7A4',
  dangerBackground: '#2B161A',
  dangerBorder: '#823B45',
  dangerText: '#F2A9B2',
  ink: '#08111F',
  footer: '#999785',
} as const;
