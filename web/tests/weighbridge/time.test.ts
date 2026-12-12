import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  beijingBusinessDateOf,
  beijingBusinessMonthStart,
  beijingBusinessToday,
  beijingClockOf,
  beijingDateOf,
  beijingMonthRange,
  beijingToday,
  useCurrentBeijingDate,
} from '../../src/features/weighbridge/time';

describe('weighbridge time (UTC+8)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('正确解析 UTC Z 与带偏移时间戳，不直接切片', () => {
    // 2026-11-24T16:30:00Z === 2026-11-25 00:30:00+08:00
    expect(beijingDateOf('2026-11-24T16:30:00Z')).toBe('2026-11-25');
    expect(beijingClockOf('2026-11-24T16:30:00Z')).toBe('00:30');
    expect(beijingBusinessDateOf('2026-11-24T16:30:00Z')).toBe('2026-11-24');

    // +08:00 零点、02:59、03:00 边界
    expect(beijingDateOf('2026-11-25T00:00:00+08:00')).toBe('2026-11-25');
    expect(beijingBusinessDateOf('2026-11-25T00:00:00+08:00')).toBe('2026-11-24');
    expect(beijingBusinessDateOf('2026-11-25T02:59:59+08:00')).toBe('2026-11-24');
    expect(beijingBusinessDateOf('2026-11-25T03:00:00+08:00')).toBe('2026-11-25');
    expect(beijingClockOf('2026-11-25T03:00:00+08:00')).toBe('03:00');
  });

  it('正确处理 UTC Z 在 02:59 与 03:00 的业务日切分', () => {
    // 2026-11-24T18:59:59Z === 2026-11-25 02:59:59+08:00
    expect(beijingBusinessDateOf('2026-11-24T18:59:59Z')).toBe('2026-11-24');
    // 2026-11-24T19:00:00Z === 2026-11-25 03:00:00+08:00
    expect(beijingBusinessDateOf('2026-11-24T19:00:00Z')).toBe('2026-11-25');
  });

  it('计算北京自然日、业务日与月范围', () => {
    const t0 = new Date('2026-02-28T16:10:00Z'); // 2026-03-01 00:10+08:00
    expect(beijingToday(t0)).toBe('2026-03-01');
    expect(beijingBusinessToday(t0)).toBe('2026-02-28');
    expect(beijingMonthRange(t0)).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(beijingBusinessMonthStart(t0)).toBe('2026-02-01');

    const t1 = new Date('2024-02-15T05:00:00Z'); // 2024 闰年 2 月
    expect(beijingMonthRange(t1)).toEqual({ from: '2024-02-01', to: '2024-02-29' });
  });

  it('useCurrentBeijingDate 在跨午夜与 03:00 时自动更新', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-24T15:59:30Z')); // 2026-11-24 23:59:30+08:00

    const { result } = renderHook(() => useCurrentBeijingDate());
    expect(result.current).toEqual({
      calendarToday: '2026-11-24',
      businessToday: '2026-11-24',
    });

    // 跨过北京午夜 -> 2026-11-25 00:00:30+08:00
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toEqual({
      calendarToday: '2026-11-25',
      businessToday: '2026-11-24',
    });

    // 跳到 03:00 之后并触发 focus
    vi.setSystemTime(new Date('2026-11-24T19:00:05Z')); // 2026-11-25 03:00:05+08:00
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current).toEqual({
      calendarToday: '2026-11-25',
      businessToday: '2026-11-25',
    });
  });
});
