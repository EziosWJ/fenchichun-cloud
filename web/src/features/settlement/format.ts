import type { Party, Price, Summary, Ticket } from './types';

export type DatePreset = 'all' | '7d' | 'month' | 'lastMonth';

export const money = (n: number) => {
  const sign = n < 0 ? '-' : '';
  return sign + (Math.abs(n) / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
};

export const tons = (n: number) => (n / 1000).toFixed(3);

export interface SettlementSegment {
  key: string;
  day: string;
  cents: number;
  count: number;
  totalKg: number;
  totalAmount: number;
}

export interface EffectivePartyPrice {
  party: string;
  name: string;
  current?: Price;
  inherited: boolean;
  upcoming?: Price;
}

export interface DailyPriceEntry {
  day: string;
  cents: number;
  source: 'adjusted' | 'inherited' | 'unpriced';
  isExclusive: boolean;
  effectiveFrom: string;
}

export type EffectivePriceKind = 'uniform' | 'exclusive';
export type EffectivePriceStatus = 'upcoming' | 'current' | 'historical';

export interface EffectivePriceInterval {
  key: string;
  party: string;
  from: string;
  to: string | null;
  cents: number;
  kind: EffectivePriceKind;
  status: EffectivePriceStatus;
  days: number | null;
}

export interface PriceLookup {
  cents: number;
  kind: EffectivePriceKind;
  effectiveFrom: string;
  interval: EffectivePriceInterval;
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
        count: 0,
        totalKg: 0,
        totalAmount: 0,
      };
      buckets.set(key, seg);
    }
    seg.count += 1;
    seg.totalKg += t.kg;
    seg.totalAmount += t.amount;
  }
  return Array.from(buckets.values()).sort(
    (a, b) => a.day.localeCompare(b.day) || a.cents - b.cents,
  );
}

export const status: Record<string, string> = {
  open: '待付款',
  unpriced: '待定价',
  pending: '待确认',
  submitted: '待确认',
  confirmed: '已收款',
  paid: '已结清',
  withdrawn: '已撤回',
  returned: '已退回',
  void: '已作废',
  changed: '已变化',
};

export const statusColor: Record<string, string> = {
  open: 'warning',
  unpriced: 'default',
  pending: 'processing',
  submitted: 'processing',
  confirmed: 'success',
  paid: 'success',
  withdrawn: 'default',
  returned: 'error',
  void: 'error',
  changed: 'error',
};

export const eventActionLabels: Record<string, string> = {
  submit: '客户提交付款凭证',
  withdraw: '客户撤回凭证',
  confirm: '确认收款',
  return: '退回凭证',
  review: '开始审核',
  reverse: '撤销下账',
};

export const metrics: [keyof Summary, string, (n: number) => string][] = [
  ['kg', '总吨数', tons],
  ['unpriced', '待定价吨数', tons],
  ['openKg', '待付吨数', tons],
  ['open', '待付金额', money],
  ['pendingKg', '待确认吨数', tons],
  ['pending', '待确认金额', money],
  ['paidKg', '结清吨数', tons],
  ['paid', '结清金额', money],
  ['overdueKg', '逾期吨数', tons],
  ['overdue', '逾期金额', money],
  ['received', '实际到账', money],
];

function shiftUtcDay(day: string, offsetDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + offsetDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function presetDateRange(preset: DatePreset, today: string): { from?: string; to?: string } {
  switch (preset) {
    case 'all':
      return { from: undefined, to: undefined };
    case '7d':
      return { from: shiftUtcDay(today, -6), to: today };
    case 'month':
      return { from: today.slice(0, 8) + '01', to: today };
    case 'lastMonth': {
      const match = /^(\d{4})-(\d{2})-/.exec(today);
      if (!match) return { from: undefined, to: undefined };
      const y = Number(match[1]);
      const m = Number(match[2]);
      const firstOfLastMonth = new Date(Date.UTC(y, m - 2, 1));
      const lastOfLastMonth = new Date(Date.UTC(y, m - 1, 0));
      const fmt = (dt: Date) =>
        `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      return { from: fmt(firstOfLastMonth), to: fmt(lastOfLastMonth) };
    }
  }
}

export function matchDatePreset(from: string | undefined, to: string | undefined, today: string): DatePreset | 'custom' {
  if (!from && !to) return 'all';
  for (const preset of ['7d', 'month', 'lastMonth'] as const) {
    const r = presetDateRange(preset, today);
    if (r.from === from && r.to === to) return preset;
  }
  return 'custom';
}

function pickLatestOnOrBefore(list: Price[], targetDay: string): Price | undefined {
  let picked: Price | undefined;
  for (const item of list) {
    if (item.day > targetDay) continue;
    if (!picked || item.day > picked.day) picked = item;
  }
  return picked;
}

function pickNearestAfter(list: Price[], targetDay: string): Price | undefined {
  let picked: Price | undefined;
  for (const item of list) {
    if (item.day <= targetDay) continue;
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

function dayNumber(day: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86400000;
}

function diffDays(later: string, earlier: string): number {
  const a = dayNumber(later);
  const b = dayNumber(earlier);
  return a === null || b === null ? 0 : Math.round(a - b);
}

function dedupePricesByDay(list: Price[]): Price[] {
  const byDay = new Map<string, Price>();
  for (const item of list) {
    byDay.set(item.day, item);
  }
  return Array.from(byDay.values()).sort((a, b) => a.day.localeCompare(b.day));
}

interface PriceTransition {
  day: string;
  cents: number;
  kind: EffectivePriceKind;
}

function priceTransitions(prices: Price[], party: string): PriceTransition[] {
  const uniform = dedupePricesByDay(prices.filter((p) => !p.party)).map((p) => ({
    day: p.day,
    cents: p.cents,
    kind: 'uniform' as const,
  }));
  const exclusive = party
    ? dedupePricesByDay(prices.filter((p) => p.party === party)).map((p) => ({
        day: p.day,
        cents: p.cents,
        kind: 'exclusive' as const,
      }))
    : [];
  // 结算 SQL 先按 party<>'' 排序，再按 day DESC：客户一旦生效专属价，后续统一价调整不再覆盖专属价。
  const firstExclusiveDay = exclusive[0]?.day;
  const merged = [
    ...uniform.filter((item) => !firstExclusiveDay || item.day < firstExclusiveDay),
    ...exclusive,
  ].sort((a, b) => a.day.localeCompare(b.day));
  const transitions: PriceTransition[] = [];
  for (const item of merged) {
    const previous = transitions[transitions.length - 1];
    if (previous && previous.cents === item.cents && previous.kind === item.kind) continue;
    transitions.push(item);
  }
  return transitions;
}

export function buildEffectivePriceIntervals(
  prices: Price[],
  party: string,
  today: string,
): EffectivePriceInterval[] {
  const transitions = priceTransitions(prices, party);
  const intervals = transitions.map((item, index): EffectivePriceInterval => {
    const next = transitions[index + 1];
    const to = next ? shiftUtcDay(next.day, -1) : null;
    const status: EffectivePriceStatus =
      item.day > today ? 'upcoming' : to === null || to >= today ? 'current' : 'historical';
    const days = to
      ? diffDays(to, item.day) + 1
      : item.day <= today
        ? diffDays(today, item.day) + 1
        : null;
    return {
      key: `${item.kind}:${item.kind === 'exclusive' ? party : ''}:${item.day}:${item.cents}`,
      party: item.kind === 'exclusive' ? party : '',
      from: item.day,
      to,
      cents: item.cents,
      kind: item.kind,
      status,
      days,
    };
  });
  return intervals.reverse();
}

export function formatEffectivePriceRange(
  interval: Pick<EffectivePriceInterval, 'from' | 'to' | 'status'>,
): string {
  if (interval.to === null) {
    return `${interval.from} ${interval.status === 'upcoming' ? '起' : '至今'}`;
  }
  return `${interval.from} ~ ${interval.to}`;
}

export function filterEffectivePriceIntervals(
  intervals: EffectivePriceInterval[],
  from?: string,
  to?: string,
): EffectivePriceInterval[] {
  return intervals.filter((item) => {
    if (to && item.from > to) return false;
    if (from && item.to !== null && item.to < from) return false;
    return true;
  });
}

export function lookupPriceOnDate(
  prices: Price[],
  party: string,
  day: string,
  today: string,
): PriceLookup | null {
  const interval = buildEffectivePriceIntervals(prices, party, today).find(
    (item) => item.from <= day && (item.to === null || day <= item.to),
  );
  if (!interval) return null;
  return {
    cents: interval.cents,
    kind: interval.kind,
    effectiveFrom: interval.from,
    interval,
  };
}

export function buildDailyPriceSchedule(
  prices: Price[],
  party: string,
  today: string,
  daysCount: number,
): DailyPriceEntry[] {
  const uniformList = prices.filter((p) => !p.party);
  const partyList = party ? prices.filter((p) => p.party === party) : [];
  const entries: DailyPriceEntry[] = [];

  for (let i = 0; i < daysCount; i += 1) {
    const d = shiftUtcDay(today, -i);
    const own = party ? pickLatestOnOrBefore(partyList, d) : undefined;
    const eff = own ?? pickLatestOnOrBefore(uniformList, d);
    if (!eff) {
      entries.push({
        day: d,
        cents: 0,
        source: 'unpriced',
        isExclusive: false,
        effectiveFrom: '',
      });
      continue;
    }
    entries.push({
      day: d,
      cents: eff.cents,
      source: eff.day === d ? 'adjusted' : 'inherited',
      isExclusive: Boolean(own),
      effectiveFrom: eff.day,
    });
  }
  return entries;
}

export function formatStatementShareText(params: {
  partyName: string;
  from?: string;
  to?: string;
  tickets: Ticket[];
}): string {
  const { partyName, from, to, tickets } = params;
  const rangeText = from && to ? `${from} 至 ${to}` : from ? `${from} 起` : to ? `截至 ${to}` : '全部期间';
  const segments = groupLinesByDayAndPrice(tickets);
  const totalKg = tickets.reduce((s, t) => s + t.kg, 0);
  const totalAmount = tickets.reduce((s, t) => s + t.amount, 0);
  const overdueCount = tickets.filter((t) => t.overdue).length;
  const lines = [
    `【酒糟结算对账单】${partyName}`,
    `区间：${rangeText}`,
    `合计：${tickets.length} 车 · ${tons(totalKg)} 吨 · ¥${money(totalAmount)} 元` +
      (overdueCount > 0 ? `（含逾期 ${overdueCount} 车）` : ''),
    ...segments.map(
      (seg) =>
        `- ${seg.day} | ${seg.cents ? `${money(seg.cents)}元/吨` : '待定价'} | ${seg.count}车 · ${tons(seg.totalKg)}吨 · ¥${money(seg.totalAmount)}`,
    ),
  ];
  return lines.join('\n');
}
