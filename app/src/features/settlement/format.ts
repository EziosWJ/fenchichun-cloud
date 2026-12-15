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

export interface SettlementSegment {
  key: string;
  day: string;
  cents: number;
  tickets: Ticket[];
  count: number;
  totalKg: number;
  totalAmount: number;
}

export interface DailyPriceEntry {
  day: string;
  cents: number;
  source: 'adjusted' | 'inherited' | 'unpriced';
  isExclusive: boolean;
  effectiveFrom: string;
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

export function groupLinesByDayAndPrice(lines: Ticket[]): SettlementSegment[] {
  const buckets = new Map<string, SettlementSegment>();
  for (const t of lines) {
    const key = `${t.day}|${t.cents}`;
    let seg = buckets.get(key);
    if (!seg) {
      seg = {
        key,
        day: t.day,
        cents: t.cents,
        tickets: [],
        count: 0,
        totalKg: 0,
        totalAmount: 0,
      };
      buckets.set(key, seg);
    }
    seg.tickets.push(t);
    seg.count += 1;
    seg.totalKg += t.kg;
    seg.totalAmount += t.amount;
  }
  const result = Array.from(buckets.values()).sort(
    (a, b) => a.day.localeCompare(b.day) || a.cents - b.cents,
  );
  for (const seg of result) {
    seg.tickets.sort((a, b) => a.id - b.id);
  }
  return result;
}

function shortMonthDay(day: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day.slice(5) : day;
}

export function paymentBreakdownSummary(p: Payment): {
  dayRange: string;
  priceCount: number;
  singlePriceCents: number | null;
} {
  if (!p.lines.length) {
    return { dayRange: '', priceCount: 0, singlePriceCents: null };
  }
  const days = [...new Set(p.lines.map((l) => l.day).filter(Boolean))].sort();
  const minDay = days[0] ?? '';
  const maxDay = days[days.length - 1] ?? minDay;
  let dayRange = '';
  if (minDay) {
    if (minDay === maxDay) {
      dayRange = shortMonthDay(minDay);
    } else if (minDay.slice(0, 4) === maxDay.slice(0, 4)) {
      dayRange = `${shortMonthDay(minDay)} ~ ${shortMonthDay(maxDay)}`;
    } else {
      dayRange = `${minDay} ~ ${maxDay}`;
    }
  }
  const uniquePrices = [...new Set(p.lines.map((l) => l.cents))];
  return {
    dayRange,
    priceCount: uniquePrices.length,
    singlePriceCents: uniquePrices.length === 1 ? (uniquePrices[0] ?? null) : null,
  };
}

export function formatSettlementShareText(partyName: string, rows: Ticket[]): string {
  const segments = groupLinesByDayAndPrice(rows);
  const totalKg = rows.reduce((n, t) => n + t.kg, 0);
  const totalAmount = rows.reduce((n, t) => n + t.amount, 0);
  const lines = [
    partyName ? `酒糟结算单 · ${partyName}` : '酒糟结算单',
    `合计：${rows.length} 车 · ${tons(totalKg)} · ${money(totalAmount)}`,
  ];
  for (const seg of segments) {
    const unit = seg.cents > 0 ? `${money(seg.cents)}/吨` : '待定价';
    lines.push(
      '',
      `${seg.day} · ${unit}（${seg.count} 车 · ${tons(seg.totalKg)} · ${money(seg.totalAmount)}）`,
    );
    for (const t of seg.tickets) {
      const amount = t.cents > 0 ? money(t.amount) : '—';
      lines.push(`- ${t.plate} · ${t.number} · ${tons(t.kg)} · ${amount}`);
    }
  }
  return lines.join('\n');
}

export function buildDailyPriceSchedule(
  prices: Price[],
  party: string,
  endDay: string,
  days = 14,
): DailyPriceEntry[] {
  if (!endDay || days <= 0) return [];
  const uniformList = prices.filter((p) => !p.party);
  const partyList = party ? prices.filter((p) => p.party === party) : [];
  const result: DailyPriceEntry[] = [];
  for (let i = 0; i < days; i++) {
    const day = shiftUtcDay(endDay, -i);
    const matched =
      (party ? pickLatestOnOrBefore(partyList, day) : undefined) ??
      pickLatestOnOrBefore(uniformList, day);
    if (!matched) {
      result.push({
        day,
        cents: 0,
        source: 'unpriced',
        isExclusive: false,
        effectiveFrom: '',
      });
      continue;
    }
    result.push({
      day,
      cents: matched.cents,
      source: matched.day === day ? 'adjusted' : 'inherited',
      isExclusive: Boolean(matched.party),
      effectiveFrom: matched.day,
    });
  }
  return result;
}
