import { get, post } from '../../lib/api/client';
import type { Ledger } from './types';
export const ledger = (params: Record<string, unknown>) => get<Ledger>('/grain-settlement/ledger', params);
export const proof = (id: number) => get<{ proof: string }>('/grain-settlement/proofs/' + id);
function requestId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}
export const execute = (input: Record<string, unknown>) =>
  post('/grain-settlement/commands', input, { headers: { 'Idempotency-Key': requestId() } });
