import { status } from './format';
import type { Access, Payment, Transfer } from './types';

export type PaymentTab = 'todo' | 'received' | 'closed' | 'all';

export interface PaymentCapabilities {
  canConfirm: boolean;
  canViewProof: boolean;
  canViewAccount: boolean;
}

export function derivePaymentCapabilities(access?: Access): PaymentCapabilities {
  const canConfirm = Boolean(access?.confirm);
  const canViewAccount = Boolean(access?.finance);
  return {
    canConfirm,
    canViewProof: canConfirm || canViewAccount,
    canViewAccount,
  };
}

export function normalizePaymentTab(raw?: string): PaymentTab | undefined {
  switch (raw) {
    case 'todo':
    case 'submitted':
    case 'review':
      return 'todo';
    case 'received':
    case 'paid':
    case 'confirmed':
      return 'received';
    case 'closed':
      return 'closed';
    case 'all':
      return 'all';
    default:
      return undefined;
  }
}

export function isPaymentTodo(p: Pick<Payment, 'state'>): boolean {
  return p.state === 'submitted';
}

export function isPaymentReceived(p: Pick<Payment, 'state'>): boolean {
  return p.state === 'confirmed' || p.state === 'paid';
}

export function isPaymentClosed(p: Pick<Payment, 'state'>): boolean {
  return p.state === 'returned' || p.state === 'withdrawn';
}

export function paymentStatusLabel(state: string): string {
  return status[state] ?? state;
}

export function paymentTotal(p: Pick<Payment, 'lines' | 'transfers'>): number {
  const lineTotal = (p.lines ?? []).reduce(
    (sum, t) => sum + (typeof t.amount === 'number' && Number.isFinite(t.amount) ? t.amount : 0),
    0,
  );
  if (lineTotal > 0) return lineTotal;
  return (p.transfers ?? []).reduce((sum, t) => sum + t.amount, 0);
}

export function paymentProofIds(p: Pick<Payment, 'proofs' | 'transfers'>): number[] {
  if (p.proofs?.length) {
    return [...p.proofs]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      .map((item) => item.id);
  }
  return (p.transfers ?? []).map((t) => t.id).filter((id) => id > 0);
}

export function paymentLegacyTransfers(p: Pick<Payment, 'transfers'>): Transfer[] {
  return (p.transfers ?? []).filter((t) => Boolean(t.serial || t.received));
}

export function countPaymentsByTab(payments: Payment[]): Record<PaymentTab, number> {
  const counts: Record<PaymentTab, number> = {
    todo: 0,
    received: 0,
    closed: 0,
    all: payments.length,
  };
  for (const p of payments) {
    if (isPaymentTodo(p)) counts.todo += 1;
    else if (isPaymentReceived(p)) counts.received += 1;
    else if (isPaymentClosed(p)) counts.closed += 1;
  }
  return counts;
}

export function filterPaymentsByTab(payments: Payment[], tab: PaymentTab): Payment[] {
  switch (tab) {
    case 'todo':
      return payments.filter(isPaymentTodo);
    case 'received':
      return payments.filter(isPaymentReceived);
    case 'closed':
      return payments.filter(isPaymentClosed);
    case 'all':
      return payments;
  }
}
