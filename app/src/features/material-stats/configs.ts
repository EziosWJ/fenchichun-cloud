import type { MaterialStatsConfig } from './types';

/** 物料编码来自 wb_cloud_material 主数据。 */
export const DISTILLER_GRAINS_CONFIG: MaterialStatsConfig = {
  title: '酒糟统计',
  subtitle: '财务专用 · 出库量与明细',
  direction: 'outbound',
  materialCodes: ['C-M-0006'],
  partyLabel: '客户',
  summaryPrefix: '出库',
  emptySubject: '酒糟',
  emptyAction: '出厂',
};

export const WOOD_CHIPS_CONFIG: MaterialStatsConfig = {
  title: '木片入库',
  subtitle: '燃料木片入库量与明细',
  direction: 'inbound',
  materialCodes: ['C-M-0008'],
  partyLabel: '供货商',
  summaryPrefix: '入库',
  emptySubject: '木片',
  emptyAction: '入库',
};

/** 收粮：入库方向，排除木片、酒曲、酒糟后的综合统计。 */
export const GRAIN_INTAKE_CONFIG: MaterialStatsConfig = {
  title: '收粮情况',
  subtitle: '原粮及辅料入库综合统计',
  direction: 'inbound',
  excludeMaterialCodes: ['C-M-0002', 'C-M-0006', 'C-M-0008'],
  partyLabel: '供货商',
  summaryPrefix: '收粮',
  emptySubject: '收粮',
  emptyAction: '记录',
};

export const KOJI_CONFIG: MaterialStatsConfig = {
  title: '酒曲情况',
  subtitle: '酒曲入库量与明细',
  direction: 'inbound',
  materialCodes: ['C-M-0002'],
  partyLabel: '供货商',
  summaryPrefix: '入库',
  emptySubject: '酒曲',
  emptyAction: '入库',
};
