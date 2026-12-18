import {
  MAX_COMMAND_JSON_BYTES,
  MAX_PROOF_COUNT,
  MAX_REMARK_LENGTH,
  paymentBody,
  proofError,
  selectionValid,
  settlementSubmitBody,
} from '../src/features/settlement/customer';
import { describe, expect, it, vi } from 'vitest';
import {
  buildDailyPriceSchedule,
  cents,
  filterPayments,
  datePresetOptions,
  formatSettlementShareText,
  groupCustomerTicketsByDate,
  groupLinesByDayAndPrice,
  groupPaymentsByDay,
  groupTicketsByDay,
  groupTicketsByMonth,
  matchDatePreset,
  monthDateRange,
  monthDayLabel,
  paymentBreakdownSummary,
  paymentDayLabel,
  paymentProofIds,
  paymentRecordView,
  paymentStatusLabel,
  paymentTotal,
  paymentWeightKg,
  resolveEffectivePrices,
  settlementDateRangeLabel,
  statusTone,
} from '../src/features/settlement/format';
import type { Party, Payment, Price, Ticket } from '../src/features/settlement/types';

vi.mock('react-native', () => ({
  AppState: {
    addEventListener: () => ({ remove: () => {} }),
  },
}));

describe('酒糟结算', () => {
  it('按分转换金额，拒绝隐式舍入和负数', () => {
    expect(cents('100.1')).toBe(10010);
    expect(cents('1.01')).toBe(101);
    for (const text of ['-25', '0.001', '1e2', '']) expect(cents(text)).toBe(0);
  });
  it('按月份、客户、业务日和单价分组并汇总', () => {
    const base = {
      party: '甲',
      name: '甲客户',
      day: '2026-12-15',
      cents: 9900,
      kg: 1000,
      amount: 9900,
    };
    const rows = [
      { ...base, id: 1, plate: '晋A1' },
      { ...base, id: 2, plate: '晋A2' },
      { ...base, id: 3, plate: '晋B1', party: '乙', name: '乙客户', day: '2026-12-16' },
      { ...base, id: 4, plate: '晋A3', day: '2026-12-14', cents: 10000, amount: 10000 },
      { ...base, id: 5, plate: '晋A4', day: '2026-11-30' },
      { ...base, id: 6, plate: '晋B2', party: '乙', name: '乙客户', day: '2026-11-30' },
    ] as Ticket[];
    const months = groupTicketsByMonth(rows);
    expect(months.map((m) => `${m.month}:${m.label}:${m.count}:${m.totalKg}`)).toEqual([
      '2026-12:2026年12月:4:4000',
      '2026-11:2026年11月:2:2000',
    ]);
    expect(months[0]?.parties.map((c) => `${c.party}:${c.count}`)).toEqual(['乙:1', '甲:3']);
    expect(
      months[0]?.parties[1]?.batches.map(
        (b) => `${b.day}:${b.cents}:${b.tickets.length}:${b.totalAmount}`,
      ),
    ).toEqual(['2026-12-15:9900:2:19800', '2026-12-14:10000:1:10000']);
  });

  it('单客户详情按日期合并同一天多张磅单', () => {
    const base = { party: '甲', name: '甲客户', day: '2026-12-15', cents: 9900, kg: 1000, amount: 9900 };
    const rows = [
      { ...base, id: 1, plate: '晋A1' },
      { ...base, id: 2, plate: '晋A2', cents: 10000, amount: 10000 },
      { ...base, id: 3, plate: '晋A3', day: '2026-12-14' },
      { ...base, id: 4, plate: '晋A4', day: '2026-11-30' },
    ] as Ticket[];
    const months = groupCustomerTicketsByDate(rows);
    expect(months.map((m) => `${m.month}:${m.count}:${m.days.length}`)).toEqual([
      '2026-12:3:2',
      '2026-11:1:1',
    ]);
    expect(months[0]?.days.map((d) => `${d.day}:${d.count}:${d.totalKg}`)).toEqual([
      '2026-12-15:2:2000',
      '2026-12-14:1:1000',
    ]);
    expect(monthDayLabel('2026-12-15')).toBe('12月15日');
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
  it('支持简化多图凭证和可选备注提交并校验上限', () => {
    const validProofs = ['iVBORw0KGgo=', '/9j/', 'iVBORw0KGgo='];
    expect(settlementSubmitBody(rows, validProofs, '  微信转账已付款  ')).toEqual({
      action: 'submit',
      tickets: [5, 2],
      prices: [12000, 11000],
      proofs: validProofs,
      remark: '微信转账已付款',
    });
    expect(settlementSubmitBody(rows, validProofs, '   ')).toEqual({
      action: 'submit',
      tickets: [5, 2],
      prices: [12000, 11000],
      proofs: validProofs,
    });
    expect(settlementSubmitBody(rows, [])).toBeNull();
    expect(settlementSubmitBody(rows, Array(MAX_PROOF_COUNT + 1).fill('/9j/'))).toBeNull();
    expect(settlementSubmitBody(rows, ['data:bad'])).toBeNull();
    expect(
      settlementSubmitBody(rows, ['/9j/'], '字'.repeat(MAX_REMARK_LENGTH + 1)),
    ).toBeNull();
    const nineProofs = Array(MAX_PROOF_COUNT).fill('/9j/');
    expect(settlementSubmitBody(rows, nineProofs)).not.toBeNull();

    const oversizedSingle = '/9j/' + 'A'.repeat(10 * 1024 * 1024 - 4);
    expect(proofError(oversizedSingle)).toBe('');
    expect(settlementSubmitBody([ticket], Array(9).fill(oversizedSingle))).toBeNull();
    expect(MAX_COMMAND_JSON_BYTES).toBe(80 * 1024 * 1024);
  });
  it('已付款、换户、重量和单价改变或票据消失必须重选', () => {
    expect(selectionValid([ticket], rows)).toBe(true);
    for (const patch of [{ state: 'paid' }, { party: '乙' }, { kg: 2 }, { cents: 1 }, { id: 9 }]) {
      expect(selectionValid([ticket], [{ ...ticket, ...patch } as Ticket])).toBe(false);
    }
  });
});

describe('结算状态、筛选与定价辅助', () => {
  it('按状态与逾期映射徽标语义色及中文标签', () => {
    expect(statusTone('open', true)).toBe('danger');
    expect(statusTone('open', false)).toBe('warning');
    expect(statusTone('pending')).toBe('info');
    expect(statusTone('submitted')).toBe('info');
    expect(statusTone('confirmed')).toBe('success');
    expect(statusTone('paid')).toBe('success');
    expect(statusTone('returned')).toBe('danger');
    expect(statusTone('unpriced')).toBe('neutral');
    expect(statusTone('withdrawn')).toBe('neutral');

    expect(paymentStatusLabel({ state: 'submitted' })).toBe('待确认');
    expect(paymentStatusLabel({ state: 'confirmed' })).toBe('已收款');
    expect(paymentStatusLabel({ state: 'paid' })).toBe('已结清');
    expect(paymentStatusLabel({ state: 'returned' })).toBe('已退回');
    expect(paymentStatusLabel({ state: 'withdrawn' })).toBe('已撤回');
  });

  it('汇总付款凭证金额、关联磅单重量及凭证图片 ID', () => {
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
    expect(paymentProofIds(p)).toEqual([100, 101]);

    const v2 = {
      id: 2,
      lines: [
        { id: 12, kg: 1000, amount: 15000 },
        { id: 13, kg: 2000, amount: 30000 },
      ],
      proofs: [
        { id: 9, sortOrder: 1 },
        { id: 7, sortOrder: 0 },
      ],
      transfers: [],
    } as unknown as Payment;
    expect(paymentTotal(v2)).toBe(45000);
    expect(paymentProofIds(v2)).toEqual([7, 9]);
  });

  it('按自然月生成快捷日期选项并匹配完整月份', () => {
    const today = '2026-01-03';
    expect(monthDateRange('2026-01')).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    expect(monthDateRange('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });

    const options = datePresetOptions(today);
    expect(options).toHaveLength(13);
    expect(options[0]).toEqual({ key: 'all', label: '全部', from: '', to: '' });
    expect(options[1]).toEqual({
      key: '2026-01',
      label: '1月',
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(options[2]).toEqual({
      key: '2025-12',
      label: '2025年12月',
      from: '2025-12-01',
      to: '2025-12-31',
    });

    expect(matchDatePreset('', '', today)).toBe('all');
    expect(matchDatePreset('2025-12-01', '2025-12-31', today)).toBe('2025-12');
    expect(matchDatePreset('2026-01-01', '2026-01-31', today)).toBe('2026-01');
    expect(matchDatePreset('2025-12-28', '2026-01-03', today)).toBe('custom');

    expect(settlementDateRangeLabel('', '', today)).toBe('全部');
    expect(settlementDateRangeLabel('2025-12-01', '2025-12-31', today)).toBe('2025年12月');
    expect(settlementDateRangeLabel('2025-12-28', '2026-01-03', today)).toBe('12-28 ~ 01-03');
    expect(settlementDateRangeLabel('2026-01-02', '', today)).toBe('01-02 起');
  });

  it('按磅单结算日期分组付款记录并汇总金额', () => {
    const line = { day: '2026-12-01', kg: 1000, cents: 10000, amount: 10000 };
    const base = {
      name: '甲客户',
      state: 'submitted',
      remark: '',
      reason: '',
      changed: false,
      proofs: [],
      transfers: [],
    };
    const rows = [
      {
        ...base,
        id: 1,
        createdAt: '2026-12-17T02:00:00Z',
        lines: [{ ...line, day: '2026-12-01' }],
      },
      {
        ...base,
        id: 2,
        createdAt: '2026-12-16T02:00:00Z',
        lines: [{ ...line, day: '2026-12-01' }],
      },
      {
        ...base,
        id: 3,
        createdAt: '2026-12-17T02:00:00Z',
        lines: [{ ...line, day: '2026-12-03', amount: 15000 }],
      },
      {
        ...base,
        id: 4,
        createdAt: '2026-12-17T02:00:00Z',
        lines: [
          { ...line, day: '2026-12-01', amount: 5000 },
          { ...line, day: '2026-12-03', amount: 5000 },
        ],
      },
      {
        ...base,
        id: 5,
        createdAt: '2026-12-02T02:00:00Z',
        lines: [],
      },
    ] as unknown as Payment[];
    const grouped = groupPaymentsByDay(rows);
    expect(
      grouped.map(
        (g) => `${g.label}:${g.payments.map((p) => p.id).join(',')}:${g.totalAmount}`,
      ),
    ).toEqual([
      '12月3日 周四:3:15000',
      '12月1日 ~ 12月3日:4:10000',
      '12月2日 周三:5:0',
      '12月1日 周二:1,2:20000',
    ]);
    expect(paymentDayLabel('')).toBe('日期未知');
  });

  it('提取付款记录行展示字段', () => {
    const payment = {
      id: 8,
      name: '甲客户',
      state: 'submitted',
      remark: '  已转账  ',
      reason: '',
      changed: false,
      createdAt: '2026-12-17T02:00:00Z',
      proofs: [{ id: 7, sortOrder: 0 }],
      transfers: [],
      lines: [
        { day: '2026-12-15', kg: 1000, cents: 10000, amount: 10000 },
        { day: '2026-12-16', kg: 2000, cents: 10000, amount: 20000 },
      ],
    } as unknown as Payment;
    expect(paymentRecordView(payment)).toEqual({
      totalAmount: 30000,
      totalKg: 3000,
      proofCount: 1,
      createdDate: '2026-12-17',
      dateLabel: '12-15 ~ 12-16',
      priceLabel: '¥100.00/吨',
      remarkText: '已转账',
    });
  });

  it('按处理状态与定点凭证筛选付款记录', () => {
    const list = [
      { id: 1, state: 'submitted' },
      { id: 2, state: 'confirmed' },
      { id: 3, state: 'paid' },
      { id: 4, state: 'returned' },
      { id: 5, state: 'withdrawn' },
    ] as Payment[];
    expect(filterPayments(list, 'all').map((p) => p.id)).toEqual([1, 2, 3, 4, 5]);
    expect(filterPayments(list, 'todo').map((p) => p.id)).toEqual([1]);
    expect(filterPayments(list, 'submitted').map((p) => p.id)).toEqual([1]);
    expect(filterPayments(list, 'confirmed').map((p) => p.id)).toEqual([2]);
    expect(filterPayments(list, 'received').map((p) => p.id)).toEqual([2, 3]);
    expect(filterPayments(list, 'paid').map((p) => p.id)).toEqual([3]);
    expect(filterPayments(list, 'returned').map((p) => p.id)).toEqual([4]);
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
