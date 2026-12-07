import { get } from '@/services/api';
import type { DistillerGrainsQuery, DistillerGrainsStats } from './types';

/** 酒糟出库统计；period=range 时必须同时提供 from/to。 */
export function fetchDistillerGrainsStats(
  params: DistillerGrainsQuery,
): Promise<DistillerGrainsStats> {
  return get<DistillerGrainsStats>(
    '/distiller-grains/stats',
    params as unknown as Record<string, unknown>,
  );
}
