export type MaterialStatsMode = 'today' | 'week' | 'month' | 'detail';
export type MaterialDateMode = 'business' | 'calendar';
export type MaterialDirection = 'inbound' | 'outbound';
export type MaterialStatsReport = 'woodChips' | 'grain' | 'koji' | 'distillerGrains';

export interface MaterialStatsDirectionSummary {
  count: number;
  netMilliTonne: number;
}

export interface MaterialStatsByDirection {
  inbound: MaterialStatsDirectionSummary;
  outbound: MaterialStatsDirectionSummary;
}

export interface MaterialStatsDay {
  date: string;
  ticketCount: number;
  netMilliTonne: number;
  byDirection?: MaterialStatsByDirection;
}

export interface MaterialStatsRecord {
  ticketNo: string;
  siteCode?: string;
  issuedAt: string;
  reportDate?: string;
  plate: string;
  materialCode?: string;
  materialName?: string;
  direction?: MaterialDirection;
  partyCode: string;
  partyName: string;
  reportingPartyCode?: string;
  reportingPartyName?: string;
  netMilliTonne: number;
}

export interface MaterialStatsParty {
  code: string;
  name: string;
}

export interface MaterialStatsData {
  from: string;
  to: string;
  dateMode?: MaterialDateMode;
  timeZone?: string;
  generatedAt?: string;
  totalNetMilliTonne: number;
  ticketCount: number;
  byDirection?: MaterialStatsByDirection;
  days: MaterialStatsDay[];
  records: MaterialStatsRecord[];
  parties: MaterialStatsParty[];
}

export interface MaterialStatsQuery {
  report?: MaterialStatsReport;
  dateMode?: MaterialDateMode;
  includeRecords?: boolean;
  period: 'today' | 'yesterday' | 'week' | 'last-week' | 'month' | 'last-month' | 'range';
  from?: string;
  to?: string;
  partyCode?: string;
  direction?: MaterialDirection;
  materialCodes?: string;
  excludeMaterialCodes?: string;
}

export type MaterialStatsVariant = 'classic' | 'cards';

export interface MaterialStatsConfig {
  title: string;
  report: MaterialStatsReport;
  defaultDateMode: MaterialDateMode;
  /** 页面版式；默认 classic，cards 用于逐页升级。 */
  variant?: MaterialStatsVariant;
  /** 是否允许从明细行查看厂端过磅单预览。 */
  ticketPreview?: boolean;
  /** 省略表示不限制方向（入库 + 出库）。 */
  direction?: MaterialDirection;
  materialCodes?: string[];
  excludeMaterialCodes?: string[];
  /** 是否支持业务日期口径；仅酒糟统计使用，其他页面固定按自然日期。 */
  businessDate?: boolean;
  /** 供收方筛选行的标签：客户 / 供货商 */
  partyLabel: string;
  /** 汇总标题中的动作：出库 / 入库 / 收粮 */
  summaryPrefix: string;
  /** 空态文案主体，如 酒糟 / 木片 / 收粮 / 酒曲 */
  emptySubject: string;
  /** 空态文案动作，如 出厂 / 入库 / 记录 */
  emptyAction: string;
}

export interface MaterialStatsDisplayRecord {
  ticketNo: string;
  siteCode?: string;
  time: string;
  plate: string;
  materialName?: string;
  direction?: MaterialDirection;
  customer: string;
  weight: string;
}

export interface MaterialStatsDirectionTotal {
  count: number;
  tonnes: number;
}

export interface MaterialStatsDayGroup {
  date: string;
  label: string;
  total: string;
  inbound: MaterialStatsDirectionTotal;
  outbound: MaterialStatsDirectionTotal;
  records: MaterialStatsDisplayRecord[];
}

export interface TicketPrintField {
  label: string;
  value: string;
}

export interface TicketPrintSheet {
  template: string;
  widthMm: number;
  heightMm: number;
  layers: number;
  title: string;
  marks: string[];
  rows: TicketPrintField[][];
}
