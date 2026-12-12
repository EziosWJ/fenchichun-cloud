import { get, getBlob } from '../../lib/api/client';
import type { MaterialStatsByDirection, MaterialStatsDateMode } from '../material-stats/api';

export interface DistillerGrainsDay {
  date: string;
  ticketCount: number;
  netMilliTonne: number;
  byDirection?: MaterialStatsByDirection;
}

export interface DistillerGrainsRecord {
  reportDate?: string;
  ticketNo: string;
  siteCode?: string;
  issuedAt: string;
  plate: string;
  reportingPartyCode?: string;
  reportingPartyName?: string;
  partyCode: string;
  partyName: string;
  netMilliTonne: number;
}

export interface DistillerGrainsCustomer {
  code: string;
  name: string;
}

export interface DistillerGrainsStats {
  from: string;
  to: string;
  dateMode?: MaterialStatsDateMode;
  timeZone?: string;
  generatedAt?: string;
  totalNetMilliTonne: number;
  ticketCount: number;
  byDirection?: MaterialStatsByDirection;
  days: DistillerGrainsDay[];
  records: DistillerGrainsRecord[];
  customers: DistillerGrainsCustomer[];
}

/** 酒糟出库统计；period=range 时必须同时提供 from/to。 */
export const distillerGrainsStats = (params: Record<string, unknown>) =>
  get<DistillerGrainsStats>('/distiller-grains/stats', params);

/** 导出当前筛选的酒糟出库明细（UTF-8 CSV，Excel 可直接打开）。 */
export const exportDistillerGrains = (params: Record<string, unknown>) =>
  getBlob('/distiller-grains/export', params);
