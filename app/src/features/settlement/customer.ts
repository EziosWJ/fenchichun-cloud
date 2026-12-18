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
export const MAX_PROOF_COUNT = 9;
export const MAX_REMARK_LENGTH = 200;
export const MAX_COMMAND_JSON_BYTES = 80 * 1024 * 1024;
export const PROOF_TOO_LARGE_MESSAGE = '单张截图不能超过 8 MiB';

export function proofError(data: string) {
  if (!/^(iVBORw0KGgo|\/9j\/)/.test(data)) return '请选择 PNG 或 JPEG 图片';
  const bytes = (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
  return bytes > MAX_PROOF_BYTES ? PROOF_TOO_LARGE_MESSAGE : '';
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 3;
}

export function settlementSubmitBody(rows: Ticket[], proofs: string[], remark = '') {
  if (
    !rows.length ||
    rows.some((t) => t.state !== 'open') ||
    !proofs.length ||
    proofs.length > MAX_PROOF_COUNT ||
    proofs.some((p) => Boolean(proofError(p)))
  ) {
    return null;
  }
  const trimmedRemark = remark.trim();
  if (Array.from(trimmedRemark).length > MAX_REMARK_LENGTH) {
    return null;
  }
  const body = {
    action: 'submit',
    tickets: rows.map((t) => t.id),
    prices: rows.map((t) => t.cents),
    proofs,
    ...(trimmedRemark ? { remark: trimmedRemark } : {}),
  };
  const header = JSON.stringify({
    ...body,
    proofs: proofs.map(() => ''),
  });
  const bytes = proofs.reduce((total, p) => total + p.length, utf8ByteLength(header));
  return bytes <= MAX_COMMAND_JSON_BYTES ? body : null;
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
