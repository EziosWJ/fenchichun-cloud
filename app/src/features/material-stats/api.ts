import { get } from '@/services/api';
import type { MaterialStatsData, MaterialStatsQuery } from './types';

/** 通用物料统计；period=range 时必须同时提供 from/to。 */
export function fetchMaterialStats(params: MaterialStatsQuery): Promise<MaterialStatsData> {
  return get<MaterialStatsData>(
    '/material-stats',
    params as unknown as Record<string, unknown>,
  );
}
