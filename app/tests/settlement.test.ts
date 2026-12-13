import { paymentBody, proofError, selectionValid } from '../src/features/settlement/customer';
import { describe, expect, it } from 'vitest';
import { cents, groups } from '../src/features/settlement/format';
import type { Ticket } from '../src/features/settlement/types';

describe('酒糟结算', () => {
  it('按分转换金额，拒绝隐式舍入和负数', () => {
    expect(cents('100.1')).toBe(10010);
    expect(cents('1.01')).toBe(101);
    for (const text of ['-25', '0.001', '1e2', '']) expect(cents(text)).toBe(0);
  });
  it('按客户、业务日、单价分组，跨车牌合并', () => {
    const t = { party: '甲', day: '2026-12-12', cents: 9900 } as Ticket;
    expect(
      groups([
        t,
        { ...t, plate: '晋A' },
        { ...t, day: '2026-12-13' },
        { ...t, party: '乙' },
        { ...t, cents: 10000 },
      ]).map((g) => g.length),
    ).toEqual([2, 1, 1, 1]);
  });
});

describe('客户整车结算', () => {
  const ticket = {
    id: 5,
    day: '2026-12-12',
    kg: 1000,
    party: '甲',
    state: 'open',
    cents: 12000,
    amount: 12000,
  } as Ticket;
  const rows = [ticket, { ...ticket, id: 2, cents: 11000, amount: 11000 }];
  const transfer = { proof: 'iVBORw0KGgo=', amount: 13000 };
  it('按选车顺序提交价格，逐笔校验凭证及分值', () => {
    expect(paymentBody(rows, [transfer, { proof: '/9j/', amount: 10000 }])).toMatchObject({
      tickets: [5, 2],
      prices: [12000, 11000],
    });
    for (const item of [
      { amount: 9999 },
      { amount: 10000, proof: '' },
      { amount: 10000, proof: 'data:' },
    ]) {
      expect(paymentBody(rows, [transfer, { ...transfer, ...item }])).toBeNull();
    }
    expect(proofError('/9j/' + 'A'.repeat(12 * 1024 * 1024))).toContain('8 MiB');
  });
  it('四张单图合规的凭证合计超过 JSON 上限时拒绝提交', () => {
    const proof = '/9j/' + 'A'.repeat(10 * 1024 * 1024 - 4);
    expect(proofError(proof)).toBe('');
    expect(paymentBody([ticket], Array(4).fill({ amount: 3000, proof }))).toBeNull();
  });
  it('已付款、换户、重量和单价改变或票据消失必须重选', () => {
    expect(selectionValid([ticket], rows)).toBe(true);
    for (const patch of [{ state: 'paid' }, { party: '乙' }, { kg: 2 }, { cents: 1 }, { id: 9 }]) {
      expect(selectionValid([ticket], [{ ...ticket, ...patch } as Ticket])).toBe(false);
    }
  });
});
