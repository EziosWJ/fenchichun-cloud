import type { CurrentUser } from '@/features/auth/types';

export const MODULE_DOMAINS = [
  { key: 'finance', label: '审批与财务' },
  { key: 'grain-intake', label: '厂区作业' },
  { key: 'business', label: '过磅与结算' },
  { key: 'stats', label: '经营统计' },
] as const;

export const APP_MODULES = [
  {
    id: 'finance-approvals',
    domain: 'finance',
    title: '审批中心',
    subtitle: '风控审批卡片、合同进度与欠票预警',
    iconName: 'ClipboardCheck',
    route: '/finance/approvals',
  },
  {
    id: 'finance-requests',
    domain: 'finance',
    title: '付款申请',
    subtitle: '发起采购/费用付款，追踪三态进度与催票',
    iconName: 'Wallet',
    route: '/finance/requests',
  },
  {
    id: 'finance-cashier',
    domain: 'finance',
    title: '出纳流水',
    subtitle: '出纳与实付流水、待付队列登记实付、退回与财务确认记账/红冲',
    iconName: 'ReceiptText',
    route: '/finance/cashier',
  },
  {
    id: 'customer-settlement',
    domain: 'finance',
    title: '客户结算',
    subtitle: '客户对账结算付款申请、审批与支付凭证',
    iconName: 'ReceiptText',
    route: '/customer-settlement',
  },
  {
    id: 'finance-invoice-scan',
    domain: 'finance',
    title: '扫码录票',
    subtitle: '增值税发票二维码本地解析预填与建档',
    iconName: 'QrCode',
    route: '/finance/invoice-scan',
  },
  {
    id: 'finance-dashboard',
    domain: 'finance',
    title: '资金概览',
    subtitle: '资金与欠票概览、账户分类余额、本月实付与欠票汇总',
    iconName: 'ChartPie',
    route: '/finance/dashboard',
  },
  {
    id: 'grain-intake-store',
    domain: 'grain-intake',
    title: '原粮入厂',
    subtitle: '原粮入厂（库管）登记流转、卸粮确认与开具出门证',
    iconName: 'Truck',
    route: '/grain-intake/flow',
  },
  {
    id: 'grain-intake-lab',
    domain: 'grain-intake',
    title: '原粮化验',
    subtitle: '原粮化验（化验员）待化验流转单录入、独立化验建单和作废重录',
    iconName: 'FlaskConical',
    route: '/grain-intake/lab',
  },
  {
    id: 'grain-intake-guard',
    domain: 'grain-intake',
    title: '出厂核验',
    subtitle: '出厂核验（门卫）核对有效磅单与出门证后放行',
    iconName: 'ShieldCheck',
    route: '/grain-intake/exit-check',
  },
  {
    id: 'weighbridge-records',
    domain: 'business',
    title: '过磅单查询',
    subtitle: '按车牌或单号查毛重、皮重与净重',
    iconName: 'Scale',
    route: '/weighbridge/records',
  },
  {
    id: 'grain-settlement-confirm',
    domain: 'business',
    title: '收款确认',
    subtitle: '核对客户付款凭证并确认收款或退回',
    iconName: 'BadgeCheck',
    route: '/finance/grain-settlement-confirm',
  },
  {
    id: 'grain-settlement-form',
    domain: 'business',
    title: '酒糟结算单',
    subtitle: '按客户勾选待付磅单生成日期单价分段结算表单',
    iconName: 'ClipboardList',
    route: '/finance/grain-settlement-form',
  },
  {
    id: 'grain-settlement-records',
    domain: 'business',
    title: '酒糟结算记录',
    subtitle: '查看酒糟付款凭证列表与收款状态',
    iconName: 'ReceiptText',
    route: '/finance/grain-settlement-records',
  },
  {
    id: 'grain-settlement-pricing',
    domain: 'business',
    title: '酒糟定价',
    subtitle: '设置酒糟统一价、客户专属价与每日价格表',
    iconName: 'Tag',
    route: '/finance/grain-settlement-pricing',
  },
  {
    id: 'grain-settlement',
    domain: 'business',
    title: '酒糟账务汇总',
    subtitle: '酒糟结算收款汇总、各客户账务与磅单明细',
    iconName: 'FileCheck2',
    route: '/finance/grain-settlement',
  },
  {
    id: 'material-stats-other',
    domain: 'stats',
    title: '粮食统计',
    subtitle: '原粮出入库量、粮食出入库量与明细',
    iconName: 'Wheat',
    route: '/business/other-materials',
  },
  {
    id: 'material-stats-wood-chips',
    domain: 'stats',
    title: '木片统计',
    subtitle: '燃料木片入库量与明细',
    iconName: 'Layers',
    route: '/business/wood-chips',
  },
  {
    id: 'material-stats-koji',
    domain: 'stats',
    title: '酒曲统计',
    subtitle: '酒曲出入库量与曲料明细',
    iconName: 'Package',
    route: '/business/koji-stats',
  },
  {
    id: 'finance-distiller-grains',
    domain: 'stats',
    title: '酒糟统计',
    subtitle: '查看酒糟出库量、按客户与时段查明细',
    iconName: 'ChartColumn',
    route: '/finance/distiller-grains',
  },
] as const;

export type AppModuleDefinition = (typeof APP_MODULES)[number];
export type ModuleId = AppModuleDefinition['id'];

export function getAccessibleModules(user: CurrentUser | null) {
  if (user?.appIdentity !== 'employee') return [];
  return APP_MODULES.filter((mod) => user.moduleIds?.includes(mod.id));
}

export function getGroupedAccessibleModules(user: CurrentUser | null, keyword = '') {
  const query = keyword.trim().toLowerCase();
  const modules = getAccessibleModules(user).filter((m) =>
    [m.title, m.subtitle].some((text) => text.toLowerCase().includes(query)),
  );
  return MODULE_DOMAINS.map((domain) => ({
    ...domain,
    modules: modules.filter((mod) => mod.domain === domain.key),
  })).filter((group) => group.modules.length);
}

export function orderedModules(ids: readonly string[], allowed: AppModuleDefinition[]) {
  return [...new Set(ids)].flatMap((id) => allowed.filter((mod) => mod.id === id));
}

const priorities: Record<string, ModuleId[]> = {
  ADMIN: ['customer-settlement', 'finance-approvals', 'finance-requests', 'grain-intake-store', 'weighbridge-records'],
  GM: [
    'customer-settlement',
    'finance-approvals',
    'grain-settlement-confirm',
    'finance-dashboard',
    'grain-settlement-pricing',
    'finance-requests',
    'weighbridge-records',
  ],
  FINANCE: [
    'customer-settlement',
    'grain-settlement-records',
    'grain-settlement-form',
    'grain-settlement',
    'finance-cashier',
  ],
  CASHIER: ['customer-settlement', 'finance-cashier'],
  GUARD: ['grain-intake-guard'],
  STORE: ['grain-intake-store'],
  LAB: ['grain-intake-lab'],
  BIZ_STAFF: ['finance-requests'],
};

export function defaultFavorites(user: CurrentUser) {
  const allowed = getAccessibleModules(user);
  const roles = Object.keys(priorities).filter((role) => user.roles.some((r) => r.roleCode === role));
  const preferred = roles.flatMap((role) => priorities[role]!);
  const ids = [...roles.map((role) => priorities[role]![0]!), ...preferred, ...allowed.map((m) => m.id)];
  return orderedModules(ids, allowed).slice(0, 4);
}

export interface Preferences {
  moduleIds: string[] | null;
  primaryAction: string | null;
}

export function resolvePreferences(user: CurrentUser, prefs: Preferences) {
  const allowed = getAccessibleModules(user);
  return {
    favorites:
      prefs.moduleIds === null
        ? defaultFavorites(user)
        : orderedModules(prefs.moduleIds, allowed).slice(0, 8),
    primary: allowed.find((mod) => mod.id === prefs.primaryAction),
  };
}

export function moduleForPath(path: string, moduleIds: string[]): ModuleId | undefined {
  const direct = APP_MODULES.find((m) => m.route === '/' + path);
  if (
    path === 'finance/cashier' &&
    !moduleIds.includes('finance-cashier') &&
    moduleIds.includes('finance-dashboard')
  )
    return 'finance-dashboard';
  if (direct) return moduleIds.includes(direct.id) ? direct.id : undefined;
  const dynamic = path.replace(/\/(?:\[id\]|[1-9]\d*)$/, '/[id]');
  const children: Record<string, ModuleId[]> = {
    'finance/expense-form': ['finance-requests'],
    'finance/requests/[id]': ['finance-requests', 'finance-approvals', 'finance-cashier'],
    'finance/contracts/[id]': [
      'finance-requests',
      'finance-approvals',
      'finance-cashier',
      'finance-dashboard',
    ],
    'finance/accounts': ['finance-dashboard'],
    'finance/accounts/index': ['finance-dashboard'],
    'finance/accounts/[id]': ['finance-dashboard'],
    'finance/unbilled': ['finance-dashboard'],
    'finance/grain-settlement-confirm/[id]': ['grain-settlement-confirm'],
    'grain-intake/register': ['grain-intake-store'],
    'grain-intake/trips/[id]': ['grain-intake-store', 'grain-intake-lab'],
  };
  return Object.hasOwn(children, dynamic)
    ? children[dynamic]!.find((id) => moduleIds.includes(id))
    : undefined;
}

export function canOpenPath(path: string, moduleIds: string[]) {
  return Boolean(moduleForPath(path, moduleIds));
}
