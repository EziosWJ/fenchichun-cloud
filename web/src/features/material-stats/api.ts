import { get } from '../../lib/api/client';

export type MaterialStatsDirection = 'inbound' | 'outbound';
export type MaterialStatsReport = 'woodChips' | 'grain' | 'koji' | 'distillerGrains';
export type MaterialStatsDateMode = 'calendar' | 'business';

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
  reportDate?: string;
  ticketNo: string;
  siteCode?: string;
  issuedAt: string;
  plate: string;
  materialCode?: string;
  materialName?: string;
  direction?: MaterialStatsDirection;
  reportingPartyCode?: string;
  reportingPartyName?: string;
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
  dateMode?: MaterialStatsDateMode;
  timeZone?: string;
  generatedAt?: string;
  totalNetMilliTonne: number;
  ticketCount: number;
  byDirection?: MaterialStatsByDirection;
  days: MaterialStatsDay[];
  records: MaterialStatsRecord[];
  parties: MaterialStatsParty[];
}

/** 通用物料统计（木片 / 粮食 / 酒曲）；period=range 时必须同时提供 from/to。 */
export const materialStats = (params: Record<string, unknown>) =>
  get<MaterialStatsData>('/material-stats', params);
