import { get } from '../../lib/api/client';

export type MaterialStatsDirection = 'inbound' | 'outbound';

export interface MaterialStatsDay {
  date: string;
  ticketCount: number;
  netMilliTonne: number;
}

export interface MaterialStatsRecord {
  ticketNo: string;
  siteCode?: string;
  issuedAt: string;
  plate: string;
  materialCode?: string;
  materialName?: string;
  direction?: MaterialStatsDirection;
  partyCode: string;
  partyName: string;
  netMilliTonne: number;
}

export interface MaterialStatsParty {
  code: string;
  name: string;
}

export interface MaterialStatsData {
  from: string;
  to: string;
  totalNetMilliTonne: number;
  ticketCount: number;
  days: MaterialStatsDay[];
  records: MaterialStatsRecord[];
  parties: MaterialStatsParty[];
}

/** 通用物料统计（木片 / 粮食 / 酒曲）；period=range 时必须同时提供 from/to。 */
export const materialStats = (params: Record<string, unknown>) =>
  get<MaterialStatsData>('/material-stats', params);
