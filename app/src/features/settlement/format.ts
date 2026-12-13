import type { Ticket } from './types';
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
