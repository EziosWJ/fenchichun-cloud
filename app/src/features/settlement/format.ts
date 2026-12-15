import type { Party, Payment, Price, Ticket } from './types';

export type SettlementTone = 'danger' | 'warning' | 'info' | 'brand' | 'success' | 'neutral';
export type DatePreset = 'all' | '7d' | '30d' | 'month';
export type PaymentStateFilter = 'all' | 'todo' | 'submitted' | 'review' | 'paid' | 'closed';

export interface CustomerDayGroup {
  day: string;
  tickets: Ticket[];
  totalKg: number;
  totalAmount: number;
  openTickets: Ticket[];
}

export interface EffectivePartyPrice {
  party: string;
  name: string;
  current?: Price;
  inherited: boolean;
  upcoming?: Price;
}

export const money = (n: number) => '¥' + (n / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
export const tons = (n: number) => (n / 1000).toFixed(3) + ' 吨';
export const status: Record<string, string> = {
  open: '待付款',
  unpriced: '待定价',
  pending: '待确认',
  submitted: '待审核',
  review: '审核中',
  paid: '已结清',
  withdrawn: '已撤回',
  returned: '已退回',
};
export const proofUri = (v: string) =>
  'data:image/' + (v.startsWith('/9j/') ? 'jpeg' : 'png') + ';base64,' + v;
export function cents(text: string) {
  const s = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return 0;
  const [whole, part = ''] = s.split('.');
  const n = Number(whole + part.padEnd(2, '0'));
  return Number.isSafeInteger(n) ? n : 0;
}
export function groups(rows: Ticket[]) {
  const result = new Map<string, Ticket[]>();
  for (const t of rows) {
    const key = [t.party, t.day, t.cents].join('|');
    if (!result.has(key)) result.set(key, []);
    result.get(key)!.push(t);
  }
  return Array.from(result.values());
}

export function statusTone(state: string, overdue = false): SettlementTone {
  if (overdue) return 'danger';
  switch (state) {
    case 'open':
      return 'warning';
    case 'pending':
    case 'submitted':
      return 'info';
    case 'review':
      return 'brand';
    case 'paid':
      return 'success';
    case 'returned':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function paymentTotal(p: Payment): number {
  return p.transfers.reduce((sum, t) => sum + t.amount, 0);
}

export function paymentWeightKg(p: Payment): number {
  return p.lines.reduce((sum, t) => sum + t.kg, 0);
}

function shiftUtcDay(day: string, offsetDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + offsetDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function presetDateRange(preset: DatePreset, today: string): { from: string; to: string } {
  switch (preset) {
    case 'all':
      return { from: '', to: '' };
    case '7d':
      return { from: shiftUtcDay(today, -6), to: today };
    case '30d':
      return { from: shiftUtcDay(today, -29), to: today };
    case 'month':
      return { from: today.slice(0, 8) + '01', to: today };
  }
}

export function matchDatePreset(from: string, to: string, today: string): DatePreset | 'custom' {
  if (!from && !to) return 'all';
  for (const preset of ['7d', '30d', 'month'] as const) {
    const range = presetDateRange(preset, today);
    if (range.from === from && range.to === to) return preset;
  }
  return 'custom';
}

export function filterPayments(
  payments: Payment[],
  filter: PaymentStateFilter,
  focus = 0,
): Payment[] {
  if (focus > 0) return payments.filter((p) => p.id === focus);
  switch (filter) {
    case 'all':
      return payments;
    case 'todo':
      return payments.filter((p) => p.state === 'submitted' || p.state === 'review');
    case 'closed':
      return payments.filter((p) => p.state === 'returned' || p.state === 'withdrawn');
    default:
      return payments.filter((p) => p.state === filter);
  }
}

export function groupTicketsByDay(tickets: Ticket[]): CustomerDayGroup[] {
  const result = new Map<string, CustomerDayGroup>();
  for (const t of tickets) {
    let group = result.get(t.day);
    if (!group) {
      group = {
        day: t.day,
        tickets: [],
        totalKg: 0,
        totalAmount: 0,
        openTickets: [],
      };
      result.set(t.day, group);
    }
    group.tickets.push(t);
    group.totalKg += t.kg;
    group.totalAmount += t.amount;
    if (t.state === 'open') group.openTickets.push(t);
  }
  return Array.from(result.values());
}

function pickLatestOnOrBefore(list: Price[], today: string): Price | undefined {
  let picked: Price | undefined;
  for (const item of list) {
    if (item.day > today) continue;
    if (!picked || item.day >= picked.day) picked = item;
  }
  return picked;
}

function pickNearestAfter(list: Price[], today: string): Price | undefined {
  let picked: Price | undefined;
  for (const item of list) {
    if (item.day <= today) continue;
    if (!picked || item.day < picked.day) picked = item;
  }
  return picked;
}

export function resolveEffectivePrices(
  prices: Price[],
  parties: Party[],
  today: string,
): {
  uniformCurrent?: Price;
  uniformUpcoming?: Price;
  partyPrices: EffectivePartyPrice[];
} {
  const uniformList = prices.filter((p) => !p.party);
  const uniformCurrent = pickLatestOnOrBefore(uniformList, today);
  const uniformUpcoming = pickNearestAfter(uniformList, today);

  const byParty = new Map<string, Price[]>();
  for (const p of prices) {
    if (!p.party) continue;
    const list = byParty.get(p.party);
    if (list) list.push(p);
    else byParty.set(p.party, [p]);
  }

  const partyPrices: EffectivePartyPrice[] = parties.map((party) => {
    const list = byParty.get(party.code) ?? [];
    const ownCurrent = pickLatestOnOrBefore(list, today);
    const upcoming = pickNearestAfter(list, today);
    if (ownCurrent) {
      return {
        party: party.code,
        name: party.name,
        current: ownCurrent,
        inherited: false,
        upcoming,
      };
    }
    return {
      party: party.code,
      name: party.name,
      current: uniformCurrent,
      inherited: Boolean(uniformCurrent),
      upcoming,
    };
  });

  return { uniformCurrent, uniformUpcoming, partyPrices };
}
