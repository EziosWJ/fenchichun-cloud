import type { Href } from 'expo-router';
import type { ThemeColors } from '@/design-system';
import type { CurrentUser } from '@/features/auth/types';
import { canAccessModule } from '@/services/permissions';

export type ModuleDomain = 'finance' | 'grain-intake' | 'business';
export type ModuleAvailability = 'ready' | 'coming_soon';

export interface AppModuleDefinition {
  id: string;
  domain: ModuleDomain;
  title: string;
  subtitle: string;
  iconName:
    | 'Wallet'
    | 'ReceiptText'
    | 'BarChart3'
    | 'Truck'
    | 'ShieldCheck'
    | 'ClipboardCheck'
    | 'QrCode'
    | 'Scale'
    | 'Building2'
    | 'Layers'
    | 'Wheat'
    | 'FlaskConical';
  status: ModuleAvailability;
  route?: Href;
  featuredOnWorkspace?: boolean;
  requiredRoles?: string[];
  requiredPermissions?: string[];
}

export interface ModuleDomainMeta {
  key: ModuleDomain;
  label: string;
  description: string;
}

export const MODULE_DOMAINS: ModuleDomainMeta[] = [
  {
    key: 'finance',
    label: '财务',
    description: '费用报销、往来对账与资金概览',
  },
  {
    key: 'grain-intake',
    label: '厂区现场',
    description: '原粮入厂、门卫核验与厂区巡检',
  },
  {
    key: 'business',
    label: '过磅与台账',
    description: '磅单查询与供货商往来档案',
  },
];

export const APP_MODULES: AppModuleDefinition[] = [
  {
    id: 'finance-approvals',
    domain: 'finance',
    title: '审批中心',
    subtitle: '风控审批卡片、合同进度与欠票预警',
    iconName: 'ClipboardCheck',
    status: 'ready',
    route: '/finance/approvals' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['BOSS', 'ADMIN'],
  },
  {
    id: 'finance-dashboard',
    domain: 'finance',
    title: '资金与欠票概览',
    subtitle: '账户分类余额、本月实付与欠票汇总',
    iconName: 'BarChart3',
    status: 'ready',
    route: '/finance/dashboard' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['BOSS', 'FINANCE', 'ADMIN'],
  },
  {
    id: 'finance-requests',
    domain: 'finance',
    title: '付款申请',
    subtitle: '发起采购/费用付款，追踪三态进度与催票',
    iconName: 'Wallet',
    status: 'ready',
    route: '/finance/requests' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['BIZ_STAFF', 'FINANCE', 'BOSS', 'ADMIN'],
  },
  {
    id: 'finance-cashier',
    domain: 'finance',
    title: '出纳与实付流水',
    subtitle: '待付队列登记实付、退回与财务确认记账/红冲',
    iconName: 'ReceiptText',
    status: 'ready',
    route: '/finance/cashier' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['CASHIER', 'FINANCE', 'ADMIN'],
  },
  {
    id: 'finance-invoice-scan',
    domain: 'finance',
    title: '扫码录票',
    subtitle: '增值税发票二维码本地解析预填与建档',
    iconName: 'QrCode',
    status: 'ready',
    route: '/finance/invoice-scan' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['FINANCE', 'ADMIN'],
  },
  {
    id: 'grain-settlement',
    domain: 'finance',
    title: '酒糟结算',
    subtitle: '磅单、付款记录与收款汇总',
    iconName: 'ReceiptText',
    status: 'ready',
    route: '/finance/grain-settlement' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['DG_OWNER', 'FINANCE'],
  },
  {
    id: 'finance-distiller-grains',
    domain: 'finance',
    title: '酒糟统计',
    subtitle: '查看酒糟出库量、按客户与时段查明细',
    iconName: 'BarChart3',
    status: 'ready',
    route: '/finance/distiller-grains' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['FINANCE', 'ADMIN'],
  },
  {
    id: 'grain-intake-store',
    domain: 'grain-intake',
    title: '原粮入厂（库管）',
    subtitle: '登记流转、卸粮确认与开具出门证',
    iconName: 'Truck',
    status: 'ready',
    route: '/grain-intake/flow' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['STORE', 'ADMIN'],
  },
  {
    id: 'grain-intake-lab',
    domain: 'grain-intake',
    title: '原粮化验（化验员）',
    subtitle: '待化验流转单录入、独立化验建单与作废重录',
    iconName: 'FlaskConical',
    status: 'ready',
    route: '/grain-intake/lab' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['LAB', 'ADMIN'],
  },
  {
    id: 'grain-intake-guard',
    domain: 'grain-intake',
    title: '出厂核验（门卫）',
    subtitle: '核对有效磅单与出门证后放行',
    iconName: 'ShieldCheck',
    status: 'ready',
    route: '/grain-intake/exit-check' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['GUARD', 'ADMIN'],
  },
  {
    id: 'weighbridge-records',
    domain: 'business',
    title: '过磅单查询',
    subtitle: '按车牌或单号查毛重、皮重与净重',
    iconName: 'Scale',
    status: 'ready',
    route: '/weighbridge/records' as Href,
    featuredOnWorkspace: true,
  },
  {
    id: 'material-stats-wood-chips',
    domain: 'finance',
    title: '木片统计',
    subtitle: '燃料木片入库量与明细',
    iconName: 'BarChart3',
    status: 'ready',
    route: '/business/wood-chips' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['FINANCE', 'STORE', 'ADMIN'],
  },
  {
    id: 'material-stats-other',
    domain: 'finance',
    title: '粮食统计',
    subtitle: '粮食出入库量与明细',
    iconName: 'BarChart3',
    status: 'ready',
    route: '/business/other-materials' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['FINANCE', 'STORE', 'ADMIN'],
  },
  {
    id: 'material-stats-koji',
    domain: 'finance',
    title: '酒曲统计',
    subtitle: '酒曲出入库量与明细',
    iconName: 'BarChart3',
    status: 'ready',
    route: '/business/koji-stats' as Href,
    featuredOnWorkspace: true,
    requiredRoles: ['FINANCE', 'STORE', 'ADMIN'],
  },
];

export interface ModuleDomainVisual {
  iconBgClass: string;
  getIconColor: (colors: ThemeColors) => string;
}

const DOMAIN_VISUALS: Record<ModuleDomain, ModuleDomainVisual> = {
  finance: {
    iconBgClass: 'bg-warning-subtle',
    getIconColor: (colors) => colors.warningForeground,
  },
  'grain-intake': {
    iconBgClass: 'bg-brand-subtle',
    getIconColor: (colors) => colors.brandText,
  },
  business: {
    iconBgClass: 'bg-success-subtle',
    getIconColor: (colors) => colors.successForeground,
  },
};

export function getModuleDomainVisual(domain: ModuleDomain): ModuleDomainVisual {
  return DOMAIN_VISUALS[domain];
}

export function getAccessibleModules(
  user: CurrentUser | null,
  permissions: string[],
): AppModuleDefinition[] {
  return APP_MODULES.filter((mod) =>
    canAccessModule(user, permissions, {
      requiredRoles: mod.requiredRoles,
      requiredPermissions: mod.requiredPermissions,
    }),
  );
}

export function getGroupedAccessibleModules(
  user: CurrentUser | null,
  permissions: string[],
): (ModuleDomainMeta & { modules: AppModuleDefinition[] })[] {
  const accessible = getAccessibleModules(user, permissions);
  return MODULE_DOMAINS.map((domain) => ({
    ...domain,
    modules: accessible.filter((mod) => mod.domain === domain.key),
  })).filter((group) => group.modules.length > 0);
}

/** Workspace cards stay contiguous by business domain so colour blocks match the apps tab. */
export function getFeaturedWorkspaceModules(
  user: CurrentUser | null,
  permissions: string[],
): AppModuleDefinition[] {
  const domainOrder = new Map(MODULE_DOMAINS.map((domain, index) => [domain.key, index]));
  return getAccessibleModules(user, permissions)
    .filter((mod) => mod.featuredOnWorkspace)
    .sort(
      (a, b) =>
        (domainOrder.get(a.domain) ?? Number.MAX_SAFE_INTEGER) -
        (domainOrder.get(b.domain) ?? Number.MAX_SAFE_INTEGER),
    );
}
