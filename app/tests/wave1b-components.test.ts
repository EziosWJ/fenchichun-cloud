import { describe, expect, it } from 'vitest';
import {
  addDaysISO,
  formatDateISO,
  getDateShortcuts,
  isDateInRange,
  normalizeDateRange,
  parseDateISO,
  resolvePeriodRange,
} from '@/components/shared/periodUtils';
import {
  countActiveFilters,
  resolveDrawerFilterLabel,
  toggleMultiFilterValue,
} from '@/components/shared/filterUtils';

describe('Wave 1B component logic helpers', () => {
  describe('date shortcuts & range bounds (periodUtils)', () => {
    it('formats and parses valid ISO dates while rejecting invalid calendar dates', () => {
      const sample = new Date(2026, 11, 18); // 2026-12-18 (Friday)
      expect(formatDateISO(sample)).toBe('2026-12-18');
      expect(addDaysISO(sample, -1)).toBe('2026-12-17');
      expect(addDaysISO(sample, 14)).toBe('2027-01-01');

      const parsed = parseDateISO('2026-02-28');
      expect(parsed).not.toBeNull();
      expect(formatDateISO(parsed!)).toBe('2026-02-28');

      expect(parseDateISO('2026-02-30')).toBeNull();
      expect(parseDateISO('invalid')).toBeNull();
    });

    it('builds today / yesterday / monthStart shortcuts respecting minDate and maxDate', () => {
      const ref = new Date(2026, 11, 18); // 2026-12-18
      const unrestricted = getDateShortcuts(ref);
      expect(unrestricted).toEqual([
        { key: 'today', label: '今天', date: '2026-12-18', disabled: false },
        { key: 'yesterday', label: '昨天', date: '2026-12-17', disabled: false },
        { key: 'monthStart', label: '本月初', date: '2026-12-01', disabled: false },
      ]);

      const bounded = getDateShortcuts(ref, { minDate: '2026-12-17', maxDate: '2026-12-17' });
      expect(bounded.find((s) => s.key === 'today')?.disabled).toBe(true);
      expect(bounded.find((s) => s.key === 'yesterday')?.disabled).toBe(false);
      expect(bounded.find((s) => s.key === 'monthStart')?.disabled).toBe(true);
    });

    it('checks inclusive date bounds accurately', () => {
      expect(isDateInRange('2026-12-18', '2026-12-18', '2026-12-18')).toBe(true);
      expect(isDateInRange('2026-12-17', '2026-12-18')).toBe(false);
      expect(isDateInRange('2026-12-19', undefined, '2026-12-18')).toBe(false);
    });
  });

  describe('PeriodBar range calculations', () => {
    it('resolves today, Monday-based week, and month-to-date ranges', () => {
      // 2026-12-18 is Friday (getDay() === 5 -> Monday is 2026-12-14)
      const friday = new Date(2026, 11, 18);
      expect(resolvePeriodRange('today', friday)).toEqual({
        startDate: '2026-12-18',
        endDate: '2026-12-18',
      });
      expect(resolvePeriodRange('week', friday)).toEqual({
        startDate: '2026-12-14',
        endDate: '2026-12-18',
      });
      expect(resolvePeriodRange('month', friday)).toEqual({
        startDate: '2026-12-01',
        endDate: '2026-12-18',
      });
    });

    it('handles Sunday as the last day of the Monday-first week', () => {
      // 2026-12-20 is Sunday -> Monday is 2026-12-14
      const sunday = new Date(2026, 11, 20);
      expect(resolvePeriodRange('week', sunday)).toEqual({
        startDate: '2026-12-14',
        endDate: '2026-12-20',
      });
    });

    it('swaps reversed custom start/end dates during normalization', () => {
      expect(normalizeDateRange('2026-12-20', '2026-12-10')).toEqual({
        startDate: '2026-12-10',
        endDate: '2026-12-20',
      });
      expect(normalizeDateRange('2026-12-10', '2026-12-20')).toEqual({
        startDate: '2026-12-10',
        endDate: '2026-12-20',
      });
      expect(normalizeDateRange('2026-12-10', '')).toEqual({
        startDate: '2026-12-10',
        endDate: '',
      });
    });
  });

  describe('FilterOptionGroup & FilterSheet state helpers', () => {
    it('toggles multi-select values without mutating original array', () => {
      const base = ['A', 'B'] as const;
      expect(toggleMultiFilterValue(base, 'C')).toEqual(['A', 'B', 'C']);
      expect(toggleMultiFilterValue(base, 'A')).toEqual(['B']);
      expect(base).toEqual(['A', 'B']);
    });

    it('counts active filters while ignoring empty values and default values', () => {
      expect(
        countActiveFilters([
          { value: 'ALL', defaultValue: 'ALL' },
          { value: '' },
          { value: null },
          { value: undefined },
          { value: false },
          { value: [] },
          { value: 'PENDING', defaultValue: 'ALL' },
          { value: ['SITE_A'] },
          { value: true },
        ]),
      ).toBe(3);
    });

    it('resolves drawer label only when active value is outside primary tabs', () => {
      const primary = new Set(['ALL', 'PENDING', 'UNPAID'] as const);
      const options = [
        { value: 'ALL', label: '全部' },
        { value: 'PENDING', label: '审批中' },
        { value: 'UNPAID', label: '待付款' },
        { value: 'REJECTED', label: '已驳回' },
      ] as const;

      expect(resolveDrawerFilterLabel('PENDING', primary, options)).toBeUndefined();
      expect(resolveDrawerFilterLabel('REJECTED', primary, options)).toBe('已驳回');
    });
  });
});
