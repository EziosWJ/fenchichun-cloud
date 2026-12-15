import { paymentBody, proofError, selectionValid } from '../src/features/settlement/customer';
import { describe, expect, it } from 'vitest';
import {
  cents,
  filterPayments,
  groups,
  groupTicketsByDay,
  matchDatePreset,
  paymentTotal,
  paymentWeightKg,
  presetDateRange,
  resolveEffectivePrices,
  statusTone,
} from '../src/features/settlement/format';
import type { Party, Payment, Price, Ticket } from '../src/features/settlement/types';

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

describe('结算状态、筛选与定价辅助', () => {
  it('按状态与逾期映射徽标语义色', () => {
    expect(statusTone('open', true)).toBe('danger');
    expect(statusTone('open', false)).toBe('warning');
    expect(statusTone('pending')).toBe('info');
    expect(statusTone('submitted')).toBe('info');
    expect(statusTone('review')).toBe('brand');
    expect(statusTone('paid')).toBe('success');
    expect(statusTone('returned')).toBe('danger');
    expect(statusTone('unpriced')).toBe('neutral');
    expect(statusTone('withdrawn')).toBe('neutral');
  });

  it('汇总付款凭证金额与关联磅单重量', () => {
    const p = {
      id: 1,
      lines: [
        { id: 10, kg: 1500 },
        { id: 11, kg: 2500 },
      ],
      transfers: [
        { id: 100, amount: 12000 },
        { id: 101, amount: 8000 },
      ],
    } as unknown as Payment;
    expect(paymentTotal(p)).toBe(20000);
    expect(paymentWeightKg(p)).toBe(4000);
  });

  it('计算并匹配快捷日期范围（含跨月跨年边界）', () => {
    const today = '2026-01-03';
    expect(presetDateRange('all', today)).toEqual({ from: '', to: '' });
    expect(presetDateRange('7d', today)).toEqual({ from: '2025-12-28', to: '2026-01-03' });
    expect(presetDateRange('30d', today)).toEqual({ from: '2025-12-05', to: '2026-01-03' });
    expect(presetDateRange('month', today)).toEqual({ from: '2026-01-01', to: '2026-01-03' });

    expect(matchDatePreset('', '', today)).toBe('all');
    expect(matchDatePreset('2025-12-28', '2026-01-03', today)).toBe('7d');
    expect(matchDatePreset('2025-12-05', '2026-01-03', today)).toBe('30d');
    expect(matchDatePreset('2026-01-01', '2026-01-03', today)).toBe('month');
    expect(matchDatePreset('2025-12-01', '2026-01-03', today)).toBe('custom');
  });

  it('按处理状态与定点凭证筛选付款记录', () => {
    const list = [
      { id: 1, state: 'submitted' },
      { id: 2, state: 'review' },
      { id: 3, state: 'paid' },
      { id: 4, state: 'returned' },
      { id: 5, state: 'withdrawn' },
    ] as Payment[];
    expect(filterPayments(list, 'all').map((p) => p.id)).toEqual([1, 2, 3, 4, 5]);
    expect(filterPayments(list, 'todo').map((p) => p.id)).toEqual([1, 2]);
    expect(filterPayments(list, 'submitted').map((p) => p.id)).toEqual([1]);
    expect(filterPayments(list, 'review').map((p) => p.id)).toEqual([2]);
    expect(filterPayments(list, 'paid').map((p) => p.id)).toEqual([3]);
    expect(filterPayments(list, 'closed').map((p) => p.id)).toEqual([4, 5]);
    expect(filterPayments(list, 'todo', 4).map((p) => p.id)).toEqual([4]);
  });

  it('按业务日分组磅单并汇总重量、金额及可付款车次', () => {
    const rows = [
      { id: 1, day: '2026-12-15', kg: 1000, amount: 10000, state: 'open' },
      { id: 2, day: '2026-12-15', kg: 2000, amount: 20000, state: 'paid' },
      { id: 3, day: '2026-12-14', kg: 1500, amount: 0, state: 'unpriced' },
    ] as Ticket[];
    const grouped = groupTicketsByDay(rows);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]).toMatchObject({
      day: '2026-12-15',
      totalKg: 3000,
      totalAmount: 30000,
    });
    expect(grouped[0]?.openTickets.map((t) => t.id)).toEqual([1]);
    expect(grouped[1]?.openTickets).toEqual([]);
  });

  it('解析当前生效单价与未来待生效单价（专属优先，否则继承统一价）', () => {
    const parties: Party[] = [
      { code: 'P1', name: '甲客户' },
      { code: 'P2', name: '乙客户' },
    ];
    const prices: Price[] = [
      { party: '', day: '2026-12-01', cents: 10000 },
      { party: '', day: '2026-12-10', cents: 11000 },
      { party: '', day: '2026-12-20', cents: 12000 },
      { party: 'P1', day: '2026-12-12', cents: 9500 },
      { party: 'P1', day: '2026-12-18', cents: 9800 },
      { party: 'P2', day: '2026-12-19', cents: 10500 },
    ];
    const res = resolveEffectivePrices(prices, parties, '2026-12-15');
    expect(res.uniformCurrent).toEqual({ party: '', day: '2026-12-10', cents: 11000 });
    expect(res.uniformUpcoming).toEqual({ party: '', day: '2026-12-20', cents: 12000 });
    expect(res.partyPrices[0]).toEqual({
      party: 'P1',
      name: '甲客户',
      current: { party: 'P1', day: '2026-12-12', cents: 9500 },
      inherited: false,
      upcoming: { party: 'P1', day: '2026-12-18', cents: 9800 },
    });
    expect(res.partyPrices[1]).toEqual({
      party: 'P2',
      name: '乙客户',
      current: { party: '', day: '2026-12-10', cents: 11000 },
      inherited: true,
      upcoming: { party: 'P2', day: '2026-12-19', cents: 10500 },
    });
  });
});
