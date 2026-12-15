import { describe, expect, it } from 'vitest';
import { groupLinesByDayAndPrice } from '../../src/features/settlement/format';
import type { Ticket } from '../../src/features/settlement/types';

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
});
