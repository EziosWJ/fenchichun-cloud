import { paymentBody, proofError, selectionValid } from '../src/features/settlement/customer';
import { describe, expect, it } from 'vitest';
import {
  buildDailyPriceSchedule,
  cents,
  filterPayments,
  formatSettlementShareText,
  groupLinesByDayAndPrice,
  groups,
  groupTicketsByDay,
  matchDatePreset,
  paymentBreakdownSummary,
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

  it('按日期和单价分组分段小计并生成排序稳定的明细', () => {
    const rows = [
      { id: 30, day: '2026-12-15', plate: '晋A3', number: 'T3', kg: 10000, cents: 31000, amount: 310000 },
      { id: 12, day: '2026-12-13', plate: '晋A2', number: 'T2', kg: 15000, cents: 30000, amount: 450000 },
      { id: 10, day: '2026-12-13', plate: '晋A1', number: 'T1', kg: 20000, cents: 30000, amount: 600000 },
      { id: 20, day: '2026-12-14', plate: '晋A4', number: 'T4', kg: 12000, cents: 30000, amount: 360000 },
      { id: 21, day: '2026-12-14', plate: '晋A5', number: 'T5', kg: 8000, cents: 30500, amount: 244000 },
    ] as Ticket[];
    const segs = groupLinesByDayAndPrice(rows);
    expect(segs.map((s) => `${s.day}:${s.cents}:${s.count}:${s.totalKg}:${s.totalAmount}`)).toEqual([
      '2026-12-13:30000:2:35000:1050000',
      '2026-12-14:30000:1:12000:360000',
      '2026-12-14:30500:1:8000:244000',
      '2026-12-15:31000:1:10000:310000',
    ]);
    expect(segs[0]?.tickets.map((t) => t.id)).toEqual([10, 12]);

    const share = formatSettlementShareText('张帅', rows);
    expect(share).toContain('酒糟结算单 · 张帅');
    expect(share).toContain('2026-12-13 · ¥300.00/吨（2 车 · 35.000 吨 · ¥10,500.00）');
    expect(share).toContain('2026-12-15 · ¥310.00/吨（1 车 · 10.000 吨 · ¥3,100.00）');
  });

  it('汇总付款凭证关联磅单的日期区间与单价数量', () => {
    const multi = {
      lines: [
        { day: '2026-12-15', cents: 31000 },
        { day: '2026-12-13', cents: 30000 },
      ],
    } as unknown as Payment;
    expect(paymentBreakdownSummary(multi)).toEqual({
      dayRange: '12-13 ~ 12-15',
      priceCount: 2,
      singlePriceCents: null,
    });

    const single = {
      lines: [
        { day: '2026-12-15', cents: 31000 },
        { day: '2026-12-15', cents: 31000 },
      ],
    } as unknown as Payment;
    expect(paymentBreakdownSummary(single)).toEqual({
      dayRange: '12-15',
      priceCount: 1,
      singlePriceCents: 31000,
    });

    const crossYear = {
      lines: [
        { day: '2025-12-31', cents: 30000 },
        { day: '2026-01-02', cents: 30000 },
      ],
    } as unknown as Payment;
    expect(paymentBreakdownSummary(crossYear).dayRange).toBe('2025-12-31 ~ 2026-01-02');
    expect(paymentBreakdownSummary({ lines: [] } as unknown as Payment)).toEqual({
      dayRange: '',
      priceCount: 0,
      singlePriceCents: null,
    });
  });

  it('按每日生成酒糟价格表：调价日切换、无调价沿用前日、专属优先于统一价、早于基价为未定价', () => {
    const prices: Price[] = [
      { party: '', day: '2026-12-13', cents: 30000 },
      { party: '', day: '2026-12-15', cents: 31000 },
      { party: 'P1', day: '2026-12-14', cents: 29500 },
    ];

    expect(buildDailyPriceSchedule(prices, '', '2026-12-15', 4)).toEqual([
      { day: '2026-12-15', cents: 31000, source: 'adjusted', isExclusive: false, effectiveFrom: '2026-12-15' },
      { day: '2026-12-14', cents: 30000, source: 'inherited', isExclusive: false, effectiveFrom: '2026-12-13' },
      { day: '2026-12-13', cents: 30000, source: 'adjusted', isExclusive: false, effectiveFrom: '2026-12-13' },
      { day: '2026-12-12', cents: 0, source: 'unpriced', isExclusive: false, effectiveFrom: '' },
    ]);

    expect(buildDailyPriceSchedule(prices, 'P1', '2026-12-15', 3)).toEqual([
      { day: '2026-12-15', cents: 29500, source: 'inherited', isExclusive: true, effectiveFrom: '2026-12-14' },
      { day: '2026-12-14', cents: 29500, source: 'adjusted', isExclusive: true, effectiveFrom: '2026-12-14' },
      { day: '2026-12-13', cents: 30000, source: 'adjusted', isExclusive: false, effectiveFrom: '2026-12-13' },
    ]);
  });
});
