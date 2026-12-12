import { describe, expect, it, vi } from 'vitest';
import {
  beijingBusinessDateOf,
  beijingBusinessMonthStart,
  beijingBusinessToday,
  beijingClockOf,
  beijingDateOf,
  beijingMonthStart,
  beijingToday,
  formatMilliTonne2,
  formatMilliTonne3,
  parseToMilliTonne,
} from '@/features/weighbridge/time';

vi.mock('react-native', () => ({
  AppState: {
    addEventListener: () => ({ remove: () => {} }),
  },
}));

describe('features/weighbridge/time', () => {
  it('converts UTC Z and +08:00 timestamps to Beijing date and clock', () => {
    // 2026-12-06T16:30:00Z == 2026-12-07 00:30:00 +08:00
    expect(beijingDateOf('2026-12-06T16:30:00Z')).toBe('2026-12-07');
    expect(beijingClockOf('2026-12-06T16:30:00Z')).toBe('00:30');
    expect(beijingBusinessDateOf('2026-12-06T16:30:00Z')).toBe('2026-12-06');

    // 2026-12-06T19:00:00Z == 2026-12-07 03:00:00 +08:00
    expect(beijingBusinessDateOf('2026-12-06T19:00:00Z')).toBe('2026-12-07');

    // Explicit +08:00
    expect(beijingDateOf('2026-12-07T02:59:00+08:00')).toBe('2026-12-07');
    expect(beijingClockOf('2026-12-07T02:59:00+08:00')).toBe('02:59');
    expect(beijingBusinessDateOf('2026-12-07T02:59:00+08:00')).toBe('2026-12-06');
  });

  it('returns empty strings for empty or sentinel timestamps', () => {
    expect(beijingDateOf('')).toBe('');
    expect(beijingDateOf(null)).toBe('');
    expect(beijingDateOf('0001-01-01T00:00:00Z')).toBe('');
    expect(beijingClockOf('0001-01-01T00:00:00Z')).toBe('');
    expect(beijingBusinessDateOf('invalid')).toBe('');
  });

  it('computes today and month start in Beijing calendar and business modes', () => {
    const preCutover = new Date('2026-11-30T18:30:00Z'); // 北京 2026-12-01 02:30
    expect(beijingToday(preCutover)).toBe('2026-12-01');
    expect(beijingMonthStart(preCutover)).toBe('2026-12-01');
    expect(beijingBusinessToday(preCutover)).toBe('2026-11-30');
    expect(beijingBusinessMonthStart(preCutover)).toBe('2026-11-01');
  });

  it('parses decimal tonne values into integer milli-tonnes without float drift', () => {
    expect(parseToMilliTonne('1.005')).toBe(1005);
    expect(parseToMilliTonne('19.450')).toBe(19450);
    expect(parseToMilliTonne('1,234.5678')).toBe(1234568);
    expect(parseToMilliTonne('-2.5')).toBe(-2500);
    expect(parseToMilliTonne(12.34)).toBe(12340);
    expect(parseToMilliTonne('')).toBe(0);
    expect(parseToMilliTonne(null)).toBe(0);
  });

  it('formats milli-tonnes to 2 and 3 decimal places with thousands separators', () => {
    expect(formatMilliTonne2(0)).toBe('0.00');
    expect(formatMilliTonne2(15325)).toBe('15.33');
    expect(formatMilliTonne2(1234560)).toBe('1,234.56');
    expect(formatMilliTonne3(1234567)).toBe('1,234.567');
    expect(formatMilliTonne3(50)).toBe('0.050');
  });
});
