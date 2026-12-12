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
    expect(groups([t, { ...t, plate: '晋A' }, { ...t, day: '2026-12-13' },
      { ...t, party: '乙' }, { ...t, cents: 10000 }]).map(g => g.length)).toEqual([2, 1, 1, 1]);
  });
});
