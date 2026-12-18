import { describe, expect, it } from 'vitest';
import {
  buildEffectivePriceIntervals,
  filterEffectivePriceIntervals,
  formatEffectivePriceRange,
  formatStatementShareText,
  groupLinesByDayAndPrice,
  lookupPriceOnDate,
  money,
  presetDateRange,
  resolveEffectivePrices,
} from '../../src/features/settlement/format';
import type { Price, Ticket } from '../../src/features/settlement/types';

describe('settlement format', () => {
  it('groups lines by day and unit price in chronological order', () => {
    const lines = [
      { id: 3, day: '2026-12-15', kg: 19800, cents: 31000, amount: 613800 },
      { id: 1, day: '2026-12-13', kg: 20000, cents: 30000, amount: 600000 },
      { id: 2, day: '2026-12-13', kg: 14900, cents: 30000, amount: 447000 },
      { id: 4, day: '2026-12-14', kg: 13200, cents: 30000, amount: 396000 },
      { id: 5, day: '2026-12-14', kg: 8000, cents: 30500, amount: 244000 },
    ] as Ticket[];

    expect(groupLinesByDayAndPrice(lines)).toEqual([
      {
        key: '2026-12-13|30000',
        day: '2026-12-13',
        cents: 30000,
        count: 2,
        totalKg: 34900,
        totalAmount: 1047000,
      },
      {
        key: '2026-12-14|30000',
        day: '2026-12-14',
        cents: 30000,
        count: 1,
        totalKg: 13200,
        totalAmount: 396000,
      },
      {
        key: '2026-12-14|30500',
        day: '2026-12-14',
        cents: 30500,
        count: 1,
        totalKg: 8000,
        totalAmount: 244000,
      },
      {
        key: '2026-12-15|31000',
        day: '2026-12-15',
        cents: 31000,
        count: 1,
        totalKg: 19800,
        totalAmount: 613800,
      },
    ]);
  });

  it('formats money with thousand separators', () => {
    expect(money(1234567)).toBe('12,345.67');
    expect(money(-500)).toBe('-5.00');
  });

  it('resolves effective uniform and party-specific prices', () => {
    const prices = [
      { party: '', day: '2026-12-01', cents: 10000 },
      { party: '', day: '2026-12-20', cents: 12000 },
      { party: 'P1', day: '2026-12-10', cents: 11000 },
    ];
    const parties = [
      { code: 'P1', name: '甲客户' },
      { code: 'P2', name: '乙客户' },
    ];
    const resolved = resolveEffectivePrices(prices, parties, '2026-12-17');
    expect(resolved.uniformCurrent?.cents).toBe(10000);
    expect(resolved.uniformUpcoming?.cents).toBe(12000);
    expect(resolved.partyPrices[0]).toMatchObject({ party: 'P1', inherited: false, current: { cents: 11000 } });
    expect(resolved.partyPrices[1]).toMatchObject({ party: 'P2', inherited: true, current: { cents: 10000 } });
  });

  it('builds uniform effective price intervals covering historical, current and upcoming prices', () => {
    const prices: Price[] = [
      { party: '', day: '2026-12-15', cents: 30000 },
      { party: '', day: '2026-12-17', cents: 32000 },
      { party: '', day: '2026-12-20', cents: 33000 },
    ];
    const intervals = buildEffectivePriceIntervals(prices, '', '2026-12-17');
    expect(
      intervals.map((item) => [item.from, item.to, item.cents, item.kind, item.status, item.days]),
    ).toEqual([
      ['2026-12-20', null, 33000, 'uniform', 'upcoming', null],
      ['2026-12-17', '2026-12-19', 32000, 'uniform', 'current', 3],
      ['2026-12-15', '2026-12-16', 30000, 'uniform', 'historical', 2],
    ]);
    expect(intervals.map(formatEffectivePriceRange)).toEqual([
      '2026-12-20 起',
      '2026-12-17 ~ 2026-12-19',
      '2026-12-15 ~ 2026-12-16',
    ]);
  });

  it('merges adjacent identical changes and formats an open current interval', () => {
    const prices: Price[] = [
      { party: '', day: '2026-12-01', cents: 10000 },
      { party: '', day: '2026-12-05', cents: 10000 },
      { party: '', day: '2026-12-10', cents: 11000 },
    ];
    const intervals = buildEffectivePriceIntervals(prices, '', '2026-12-17');
    expect(intervals.map((item) => [item.from, item.to, item.cents, item.status, item.days])).toEqual([
      ['2026-12-10', null, 11000, 'current', 8],
      ['2026-12-01', '2026-12-09', 10000, 'historical', 9],
    ]);
    expect(formatEffectivePriceRange(intervals[0])).toBe('2026-12-10 至今');
  });

  it('keeps exclusive prices ahead of later uniform adjustments like settlement SQL', () => {
    const prices: Price[] = [
      { party: '', day: '2026-12-01', cents: 10000 },
      { party: '', day: '2026-12-10', cents: 11000 },
      { party: 'P1', day: '2026-12-05', cents: 20000 },
      { party: '', day: '2026-12-15', cents: 12000 },
      { party: '', day: '2026-12-20', cents: 13000 },
      { party: 'P1', day: '2026-12-25', cents: 22000 },
    ];
    const intervals = buildEffectivePriceIntervals(prices, 'P1', '2026-12-17');
    expect(
      intervals.map((item) => [item.from, item.to, item.cents, item.kind, item.status, item.days]),
    ).toEqual([
      ['2026-12-25', null, 22000, 'exclusive', 'upcoming', null],
      ['2026-12-05', '2026-12-24', 20000, 'exclusive', 'current', 20],
      ['2026-12-01', '2026-12-04', 10000, 'uniform', 'historical', 4],
    ]);
  });

  it('applies uniform changes before a future exclusive price starts', () => {
    const prices: Price[] = [
      { party: '', day: '2026-12-01', cents: 10000 },
      { party: '', day: '2026-12-10', cents: 11000 },
      { party: 'P1', day: '2026-12-20', cents: 20000 },
    ];
    const intervals = buildEffectivePriceIntervals(prices, 'P1', '2026-12-17');
    expect(
      intervals.map((item) => [item.from, item.to, item.cents, item.kind, item.status]),
    ).toEqual([
      ['2026-12-20', null, 20000, 'exclusive', 'upcoming'],
      ['2026-12-10', '2026-12-19', 11000, 'uniform', 'current'],
      ['2026-12-01', '2026-12-09', 10000, 'uniform', 'historical'],
    ]);
  });

  it('looks up the effective price on any past, current or future business day', () => {
    const prices: Price[] = [
      { party: '', day: '2026-12-01', cents: 10000 },
      { party: '', day: '2026-12-10', cents: 11000 },
      { party: 'P1', day: '2026-12-05', cents: 20000 },
      { party: '', day: '2026-12-20', cents: 13000 },
      { party: 'P1', day: '2026-12-25', cents: 22000 },
    ];
    expect(lookupPriceOnDate(prices, '', '2026-12-16', '2026-12-17')).toMatchObject({
      cents: 11000,
      kind: 'uniform',
      effectiveFrom: '2026-12-10',
    });
    expect(lookupPriceOnDate(prices, '', '2026-12-20', '2026-12-17')).toMatchObject({
      cents: 13000,
      kind: 'uniform',
      effectiveFrom: '2026-12-20',
    });
    expect(lookupPriceOnDate(prices, 'P1', '2026-12-04', '2026-12-17')).toMatchObject({
      cents: 10000,
      kind: 'uniform',
      effectiveFrom: '2026-12-01',
    });
    expect(lookupPriceOnDate(prices, 'P1', '2026-12-16', '2026-12-17')).toMatchObject({
      cents: 20000,
      kind: 'exclusive',
      effectiveFrom: '2026-12-05',
    });
    expect(lookupPriceOnDate(prices, 'P1', '2026-12-25', '2026-12-17')).toMatchObject({
      cents: 22000,
      kind: 'exclusive',
      effectiveFrom: '2026-12-25',
    });
    expect(lookupPriceOnDate(prices, 'P1', '2026-11-30', '2026-12-17')).toBeNull();
  });

  it('filters effective price intervals by intersection with a date range', () => {
    const intervals = buildEffectivePriceIntervals(
      [
        { party: '', day: '2026-12-15', cents: 30000 },
        { party: '', day: '2026-12-17', cents: 32000 },
        { party: '', day: '2026-12-20', cents: 33000 },
      ],
      '',
      '2026-12-17',
    );
    expect(
      filterEffectivePriceIntervals(intervals, '2026-12-16', '2026-12-17').map((item) => item.from),
    ).toEqual(['2026-12-17', '2026-12-15']);
    expect(filterEffectivePriceIntervals(intervals, '2026-12-20', undefined).map((item) => item.from)).toEqual([
      '2026-12-20',
    ]);
    expect(filterEffectivePriceIntervals(intervals, '2026-12-18', undefined).map((item) => item.from)).toEqual([
      '2026-12-20',
      '2026-12-17',
    ]);
    expect(filterEffectivePriceIntervals(intervals, undefined, '2026-12-14')).toEqual([]);
  });

  it('computes preset ranges and statement share text', () => {
    expect(presetDateRange('7d', '2026-12-17')).toEqual({ from: '2026-12-11', to: '2026-12-17' });
    expect(presetDateRange('lastMonth', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    const text = formatStatementShareText({
      partyName: '甲客户',
      from: '2026-12-01',
      to: '2026-12-17',
      tickets: [
        { id: 1, day: '2026-12-10', kg: 10000, cents: 20000, amount: 200000, overdue: true } as Ticket,
      ],
    });
    expect(text).toContain('甲客户');
    expect(text).toContain('含逾期 1 车');
    expect(text).toContain('2,000.00');
  });
});
