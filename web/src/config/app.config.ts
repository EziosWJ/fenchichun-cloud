import { brand } from '../generated/branding/brand';
import { defaultTheme } from './themePreference';

export type { DefaultThemePreference } from './themePreference';

export const appConfig = Object.freeze({
  name: brand.brandName,
  brandName: brand.brandName,
  brandSubtitle: '厂云管理平台',
  shortName: brand.shortName,
  description: '汾池春酒业综合管理大平台',
  logoText: brand.initial,
  brandColor: brand.primaryColor,
  platformColor: '#9e3b2c',
  footerText: '© 2026 ' + brand.brandName + ' · 厂云综合管理平台',
  sidebarCaption: brand.brandName + ' · 厂云协同',
  loginTitle: '酿造匠心，厂云协同',
  loginSubtitle: '覆盖原粮入厂流转、化验质检、智能过磅对账与多厂区经营分析的一体化管理平台。',
  defaultTheme,
});
