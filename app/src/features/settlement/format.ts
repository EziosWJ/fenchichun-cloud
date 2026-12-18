import { beijingDateOf } from '@/features/weighbridge/time';
import type { Party, Payment, Price, Ticket } from './types';

export type SettlementTone = 'danger' | 'warning' | 'info' | 'brand' | 'success' | 'neutral';
export interface DatePresetOption {
  key: string;
  label: string;
  from: string;
  to: string;
}
export type PaymentStateFilter =
  | 'all'
  | 'todo'
  | 'submitted'
  | 'confirmed'
  | 'received'
  | 'paid'
  | 'closed'
  | 'returned';

export interface TicketBatch {
  day: string;
  cents: number;
  tickets: Ticket[];
  totalKg: number;
  totalAmount: number;
}

export interface CustomerMonthTickets {
  party: string;
  name: string;
  batches: TicketBatch[];
  count: number;
  totalKg: number;
  totalAmount: number;
}

export interface MonthTickets {
  month: string;
  label: string;
  parties: CustomerMonthTickets[];
  count: number;
  totalKg: number;
  totalAmount: number;
}

export interface CustomerDayTickets {
  day: string;
  tickets: Ticket[];
  count: number;
  totalKg: number;
  totalAmount: number;
}

export interface CustomerMonthDays {
  month: string;
  label: string;
  days: CustomerDayTickets[];
  count: number;
  totalKg: number;
  totalAmount: number;
}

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
  submitted: '待确认',
  confirmed: '已收款',
  review: '审核中',
  paid: '已结清',
  withdrawn: '已撤回',
  returned: '已退回',
};
export function paymentStatusLabel(p: Pick<Payment, 'state'>): string {
  switch (p.state) {
    case 'submitted':
      return '待确认';
    case 'confirmed':
      return '已收款';
    case 'paid':
      return '已结清';
    case 'returned':
      return '已退回';
    case 'withdrawn':
      return '已撤回';
    default:
      return status[p.state] ?? p.state;
  }
}
export const proofUri = (v: string) =>
  'data:image/' + (v.startsWith('/9j/') ? 'jpeg' : 'png') + ';base64,' + v;
export function cents(text: string) {
  const s = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return 0;
  const [whole, part = ''] = s.split('.');
  const n = Number(whole + part.padEnd(2, '0'));
  return Number.isSafeInteger(n) ? n : 0;
}
export function groupTicketsByMonth(rows: Ticket[]): MonthTickets[] {
  const months = new Map<string, MonthTickets>();
  const customers = new Map<string, CustomerMonthTickets>();
  const batches = new Map<string, TicketBatch>();
  for (const t of rows) {
    const monthKey = t.day.slice(0, 7);
    let month = months.get(monthKey);
    if (!month) {
      month = {
        month: monthKey,
        label: monthLabel(monthKey),
        parties: [],
        count: 0,
        totalKg: 0,
        totalAmount: 0,
      };
      months.set(monthKey, month);
    }
    const customerKey = `${monthKey}|${t.party}`;
    let customer = customers.get(customerKey);
    if (!customer) {
      customer = {
        party: t.party,
        name: t.name,
        batches: [],
        count: 0,
        totalKg: 0,
        totalAmount: 0,
      };
      customers.set(customerKey, customer);
      month.parties.push(customer);
    }
    const batchKey = `${customerKey}|${t.day}|${t.cents}`;
    let batch = batches.get(batchKey);
    if (!batch) {
      batch = { day: t.day, cents: t.cents, tickets: [], totalKg: 0, totalAmount: 0 };
      batches.set(batchKey, batch);
      customer.batches.push(batch);
    }
    batch.tickets.push(t);
    batch.totalKg += t.kg;
    batch.totalAmount += t.amount;
    month.count += 1;
    month.totalKg += t.kg;
    month.totalAmount += t.amount;
    customer.count += 1;
    customer.totalKg += t.kg;
    customer.totalAmount += t.amount;
  }
  const result = Array.from(months.values()).sort((a, b) => b.month.localeCompare(a.month));
  for (const month of result) {
    month.parties.sort((a, b) => {
      const aDay = a.batches.reduce((max, x) => (x.day > max ? x.day : max), '');
      const bDay = b.batches.reduce((max, x) => (x.day > max ? x.day : max), '');
      return bDay.localeCompare(aDay) || a.name.localeCompare(b.name, 'zh-CN') || a.party.localeCompare(b.party);
    });
    for (const customer of month.parties) {
      customer.batches.sort((a, b) => b.day.localeCompare(a.day) || b.cents - a.cents);
      for (const batch of customer.batches) {
        batch.tickets.sort((a, b) => b.id - a.id);
      }
    }
  }
  return result;
}

function monthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  return `${match[1]}年${Number(match[2])}月`;
}

export function groupCustomerTicketsByDate(rows: Ticket[]): CustomerMonthDays[] {
  const months = new Map<string, CustomerMonthDays>();
  const days = new Map<string, CustomerDayTickets>();
  for (const t of rows) {
    const monthKey = t.day.slice(0, 7);
    let month = months.get(monthKey);
    if (!month) {
      month = {
        month: monthKey,
        label: monthLabel(monthKey),
        days: [],
        count: 0,
        totalKg: 0,
        totalAmount: 0,
      };
      months.set(monthKey, month);
    }
    const dayKey = `${monthKey}|${t.day}`;
    let day = days.get(dayKey);
    if (!day) {
      day = { day: t.day, tickets: [], count: 0, totalKg: 0, totalAmount: 0 };
      days.set(dayKey, day);
      month.days.push(day);
    }
    day.tickets.push(t);
    day.count += 1;
    day.totalKg += t.kg;
    day.totalAmount += t.amount;
    month.count += 1;
    month.totalKg += t.kg;
    month.totalAmount += t.amount;
  }
  const result = Array.from(months.values()).sort((a, b) => b.month.localeCompare(a.month));
  for (const month of result) {
    month.days.sort((a, b) => b.day.localeCompare(a.day));
    for (const day of month.days) {
      day.tickets.sort((a, b) => b.id - a.id);
    }
  }
  return result;
}

export function monthDayLabel(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  return `${Number(match[2])}月${Number(match[3])}日`;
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
    case 'confirmed':
    case 'paid':
      return 'success';
    case 'returned':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function paymentTotal(p: Payment): number {
  const lineTotal = (p.lines ?? []).reduce(
    (sum, t) => sum + (typeof t.amount === 'number' && Number.isFinite(t.amount) ? t.amount : 0),
    0,
  );
  if (lineTotal > 0) return lineTotal;
  return (p.transfers ?? []).reduce((sum, t) => sum + t.amount, 0);
}

export function paymentProofIds(p: Payment): number[] {
  if (p.proofs?.length) {
    return [...p.proofs]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      .map((item) => item.id);
  }
  return (p.transfers ?? []).map((t) => t.id).filter((id) => id > 0);
}

export function paymentWeightKg(p: Payment): number {
  return p.lines.reduce((sum, t) => sum + t.kg, 0);
}

export interface PaymentRecordView {
  totalAmount: number;
  totalKg: number;
  proofCount: number;
  createdDate: string;
  dateLabel: string;
  priceLabel: string;
  remarkText: string;
}

/** 付款记录在列表里展示的派生字段，避免多个行组件各自拼装。 */
export function paymentRecordView(p: Payment): PaymentRecordView {
  const breakdown = paymentBreakdownSummary(p);
  const createdDate = beijingDateOf(p.createdAt);
  const priceLabel =
    breakdown.priceCount === 1 && breakdown.singlePriceCents
      ? `${money(breakdown.singlePriceCents)}/吨`
      : breakdown.priceCount > 1
        ? `${breakdown.priceCount} 个单价`
        : '';
  return {
    totalAmount: paymentTotal(p),
    totalKg: paymentWeightKg(p),
    proofCount: paymentProofIds(p).length,
    createdDate,
    dateLabel: breakdown.dayRange || createdDate,
    priceLabel,
    remarkText: p.remark?.trim() ?? '',
  };
}

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function paymentDayLabel(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day || '日期未知';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const weekday = WEEKDAY_LABELS[new Date(Date.UTC(year, month - 1, date)).getUTCDay()] ?? '';
  return `${month}月${date}日 ${weekday}`.trim();
}

export interface PaymentDayGroup {
  day: string;
  endDay: string;
  label: string;
  payments: Payment[];
  totalAmount: number;
}

function paymentTicketDays(p: Payment): string[] {
  return [...new Set(p.lines.map((line) => line.day).filter(Boolean))].sort();
}

/** 付款记录归属的磅单结算日期；无磅单明细时退回提交日期，保证记录不丢失。 */
function paymentSettlementRange(p: Payment): { day: string; endDay: string } {
  const days = paymentTicketDays(p);
  if (days.length > 0) {
    return { day: days[0] ?? '', endDay: days[days.length - 1] ?? days[0] ?? '' };
  }
  const createdDate = beijingDateOf(p.createdAt);
  return { day: createdDate, endDay: createdDate };
}

/** 按磅单结算日期分组并汇总金额；跨日付款独立成组，组按结算日期倒序排列。 */
export function groupPaymentsByDay(payments: Payment[]): PaymentDayGroup[] {
  const groups = new Map<string, PaymentDayGroup>();
  for (const payment of payments) {
    const { day, endDay } = paymentSettlementRange(payment);
    const key = `${day}|${endDay}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        day,
        endDay,
        label:
          day && endDay && day !== endDay
            ? `${monthDayLabel(day)} ~ ${monthDayLabel(endDay)}`
            : paymentDayLabel(day),
        payments: [],
        totalAmount: 0,
      };
      groups.set(key, group);
    }
    group.payments.push(payment);
    group.totalAmount += paymentTotal(payment);
  }
  return [...groups.values()].sort(
    (a, b) => b.endDay.localeCompare(a.endDay) || b.day.localeCompare(a.day),
  );
}

export function settlementDateRangeLabel(from: string, to: string, today: string): string {
  if (!from && !to) return '全部';
  const matched = datePresetOptions(today).find((opt) => opt.from === from && opt.to === to);
  if (matched) return matched.label;
  if (from && to) {
    return from === to ? shortMonthDay(from) : `${shortMonthDay(from)} ~ ${shortMonthDay(to)}`;
  }
  return from ? `${shortMonthDay(from)} 起` : `截至 ${shortMonthDay(to)}`;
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

export function monthDateRange(month: string): { from: string; to: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return { from: '', to: '' };
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return { from: '', to: '' };
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return {
    from: `${match[1]}-${match[2]}-01`,
    to: `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function datePresetOptions(today: string, monthCount = 12): DatePresetOption[] {
  const match = /^(\d{4})-(\d{2})/.exec(today);
  const thisYear = match ? Number(match[1]) : new Date().getUTCFullYear();
  const thisMonth = match ? Number(match[2]) : new Date().getUTCMonth() + 1;
  const options: DatePresetOption[] = [{ key: 'all', label: '全部', from: '', to: '' }];
  for (let i = 0; i < monthCount; i++) {
    const dt = new Date(Date.UTC(thisYear, thisMonth - 1 - i, 1));
    const year = dt.getUTCFullYear();
    const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const key = `${year}-${month}`;
    options.push({
      key,
      label: year === thisYear ? `${Number(month)}月` : `${year}年${Number(month)}月`,
      ...monthDateRange(key),
    });
  }
  return options;
}

export function matchDatePreset(from: string, to: string, today: string): string {
  if (!from && !to) return 'all';
  const matched = datePresetOptions(today).find((opt) => opt.from === from && opt.to === to);
  return matched?.key ?? 'custom';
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
    case 'received':
      return payments.filter((p) => p.state === 'confirmed' || p.state === 'paid');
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

export function shortMonthDay(day: string): string {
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
  const days = paymentTicketDays(p);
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
