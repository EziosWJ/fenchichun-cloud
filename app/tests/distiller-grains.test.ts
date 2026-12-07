import { describe, expect, it } from 'vitest';
import {
  buildDayRows,
  buildWeekRows,
  formatDistillerTonnes,
  groupRecords,
  rangeText,
} from '@/features/distiller-grains/utils';

describe('features/distiller-grains/utils', () => {
  it('formats milli-tonnes to two decimals with thousands separator', () => {
    expect(formatDistillerTonnes(0)).toBe('0.00');
    expect(formatDistillerTonnes(15325)).toBe('15.33');
    expect(formatDistillerTonnes(1234560)).toBe('1,234.56');
  });

  it('formats single-day and multi-day range labels', () => {
    expect(rangeText('2026-12-06', '2026-12-06')).toBe('12月6日');
    expect(rangeText('2026-12-01', '2026-12-06')).toBe('12月1日—12月6日');
  });

  it('groups records by date descending and computes daily subtotals', () => {
    const groups = groupRecords([
      {
        ticketNo: 'T1',
        issuedAt: '2026-12-05T09:10:00+08:00',
        plate: '晋J·11111',
        partyCode: 'C1',
        partyName: '牧原养殖',
        netMilliTonne: 12000,
      },
      {
        ticketNo: 'T2',
        issuedAt: '2026-12-06T10:25:00+08:00',
        plate: '晋J·22222',
        partyCode: 'C2',
        partyName: '',
        netMilliTonne: 15500,
      },
    ]);

    expect(groups.length).toBe(2);
    expect(groups[0]?.date).toBe('2026-12-06');
    expect(groups[0]?.total).toBe('15.50');
    expect(groups[0]?.records[0]?.customer).toBe('—');
    expect(groups[1]?.date).toBe('2026-12-05');
  });

  it('builds day rows and clips week rows to [from, to]', () => {
    const days = [
      { date: '2026-12-01', ticketCount: 2, netMilliTonne: 30000 },
      { date: '2026-12-06', ticketCount: 1, netMilliTonne: 14500 },
      { date: '2026-12-07', ticketCount: 3, netMilliTonne: 45000 },
    ];

    const dayRows = buildDayRows(days);
    expect(dayRows[0]?.meta).toBe('2 车');
    expect(dayRows[0]?.weight).toBe('30.00');

    const weekRows = buildWeekRows(days, '2026-12-01', '2026-12-07');
    expect(weekRows.length).toBe(2);
    // 2026-12-01 (周二) 与 2026-12-06 (周日) 同属第一周，start 裁剪为 2026-12-01
    expect(weekRows[0]?.start).toBe('2026-12-01');
    expect(weekRows[0]?.end).toBe('2026-12-06');
    expect(weekRows[0]?.meta).toBe('3 车');
    expect(weekRows[0]?.weight).toBe('44.50');
    // 2026-12-07 (周一) 属第二周，end 裁剪为 2026-12-07
    expect(weekRows[1]?.start).toBe('2026-12-07');
    expect(weekRows[1]?.end).toBe('2026-12-07');
    expect(weekRows[1]?.meta).toBe('3 车');
  });
});
