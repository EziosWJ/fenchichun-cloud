import type { Summary, Ticket } from './types';
export const money = (n: number) => (n / 100).toFixed(2);
export const tons = (n: number) => (n / 1000).toFixed(3);

export interface SettlementSegment {
  key: string;
  day: string;
  cents: number;
  count: number;
  totalKg: number;
  totalAmount: number;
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
  submitted: '待审核',
  review: '审核中',
  paid: '已结清',
  withdrawn: '已撤回',
  returned: '已退回',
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
export function csv(rows: Summary[]) {
  const safe = (s: string) => '"' + (/^[\s=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
  return (
    '\uFEFF' +
    [
      ['客户编码', '客户', '车次', ...metrics.map((m) => m[1])],
      ...rows.map((s) => [
        safe(s.party),
        safe(s.name),
        s.count,
        ...metrics.map(([k, , format]) => format(Number(s[k]))),
      ]),
    ]
      .map((r) => r.join(','))
      .join('\r\n')
  );
}
