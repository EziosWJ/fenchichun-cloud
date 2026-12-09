import type { MaterialStatsConfig } from './types';

/** 物料编码来自 wb_cloud_material 主数据。 */
export const DISTILLER_GRAINS_CONFIG: MaterialStatsConfig = {
  title: '酒糟统计',
  variant: 'cards',
  ticketPreview: true,
  direction: 'outbound',
  materialCodes: ['C-M-0006'],
  partyLabel: '客户',
  summaryPrefix: '出库',
  emptySubject: '酒糟',
  emptyAction: '出厂',
  businessDate: true,
};

export const WOOD_CHIPS_CONFIG: MaterialStatsConfig = {
  title: '木片入库',
  variant: 'cards',
  ticketPreview: true,
  direction: 'inbound',
  materialCodes: ['C-M-0008'],
  partyLabel: '供货商',
  summaryPrefix: '入库',
  emptySubject: '木片',
  emptyAction: '入库',
};

/** 收粮：不限方向，排除木片、酒曲、酒糟后的其他物料综合统计。 */
export const OTHER_MATERIALS_CONFIG: MaterialStatsConfig = {
  title: '其他物料',
  variant: 'cards',
  ticketPreview: true,
  excludeMaterialCodes: ['C-M-0002', 'C-M-0006', 'C-M-0008'],
  partyLabel: '供收方',
  summaryPrefix: '',
  emptySubject: '其他物料',
  emptyAction: '数据',
};

export const KOJI_CONFIG: MaterialStatsConfig = {
  title: '酒曲情况',
  variant: 'cards',
  ticketPreview: true,
  materialCodes: ['C-M-0002'],
  partyLabel: '供收方',
  summaryPrefix: '',
  emptySubject: '酒曲',
  emptyAction: '数据',
};
