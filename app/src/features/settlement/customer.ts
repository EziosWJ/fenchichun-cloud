import type { Ticket } from './types';

export function selectionValid(selected: Ticket[], rows: Ticket[]) {
  const current = new Map(rows.map((t) => [t.id, t]));
  return selected.every((t) => {
    const now = current.get(t.id);
    return (
      now?.state === 'open' &&
      now.party === t.party &&
      now.day === t.day &&
      now.kg === t.kg &&
      now.cents === t.cents &&
      now.amount === t.amount
    );
  });
}

export const MAX_PROOF_BYTES = 8 * 1024 * 1024;
export const PROOF_TOO_LARGE_MESSAGE = '单张截图不能超过 8 MiB';

export function proofError(data: string) {
  if (!/^(iVBORw0KGgo|\/9j\/)/.test(data)) return '请选择 PNG 或 JPEG 图片';
  const bytes = (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
  return bytes > MAX_PROOF_BYTES ? PROOF_TOO_LARGE_MESSAGE : '';
}

export function paymentBody(rows: Ticket[], transfers: { amount: number; proof: string }[]) {
  const body = {
    action: 'submit',
    tickets: rows.map((t) => t.id),
    prices: rows.map((t) => t.cents),
    transfers,
  };
  if (
    !rows.length ||
    rows.some((t) => t.state !== 'open') ||
    !transfers.length ||
    transfers.some((t) => !Number.isSafeInteger(t.amount) || t.amount <= 0 || proofError(t.proof))
  )
    return null;
  if (rows.reduce((n, t) => n + t.amount, 0) !== transfers.reduce((n, t) => n + t.amount, 0))
    return null;
  // Payload contains only ASCII keys, numbers and Base64.
  const header = JSON.stringify({
    ...body,
    transfers: transfers.map(({ amount }) => ({ amount, proof: '' })),
  });
  const bytes = transfers.reduce((total, t) => total + t.proof.length, header.length);
  return bytes <= 40 * 1024 * 1024 ? body : null;
}
