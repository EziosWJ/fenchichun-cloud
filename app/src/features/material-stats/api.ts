import { get } from '@/services/api';
import type { MaterialStatsData, MaterialStatsQuery, TicketPrintSheet } from './types';

/** 通用物料统计；period=range 时必须同时提供 from/to。 */
export function fetchMaterialStats(params: MaterialStatsQuery): Promise<MaterialStatsData> {
  return get<MaterialStatsData>(
    '/material-stats',
    params as unknown as Record<string, unknown>,
  );
}

/** 云端按厂端最终单据版式生成的只读打印结构。 */
export function fetchTicketPrintSheet(
  siteCode: string,
  ticketNo: string,
): Promise<TicketPrintSheet> {
  return get<TicketPrintSheet>(
    `/weighbridge/tickets/${encodeURIComponent(siteCode)}/${encodeURIComponent(ticketNo)}/print-sheet`,
  );
}
