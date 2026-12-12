import { get, post, generateIdempotencyKey } from '@/services/api';
import type { Ledger } from './types';
export const ledger = (filters: Record<string, string>) =>
  get<Ledger>('/grain-settlement/ledger', filters);
export const proof = (id: number) => get<{ proof: string }>('/grain-settlement/proofs/' + id);
export const execute = (input: Record<string, unknown>) =>
  post('/grain-settlement/commands', input, {
    timeout: 90000,
    headers: { 'Idempotency-Key': generateIdempotencyKey() },
  });
