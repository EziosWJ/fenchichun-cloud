import { describe, expect, it, vi } from 'vitest';
import {
  businessDateOf,
  businessToday,
  calendarDateOf,
  filterRecordsByBusinessRange,
  formatMaterialTonnes,
  groupRecords,
  inclusiveDays,
  mondayOf,
  rangeText,
  summarizeRecords,
} from '@/features/material-stats/utils';

vi.mock('react-native', () => ({
  AppState: {
    addEventListener: () => ({ remove: () => {} }),
  },
}));

describe('features/material-stats/utils', () => {
  it('formats milli-tonnes to two decimals with thousands separator', () => {
    expect(formatMaterialTonnes(0)).toBe('0.00');
    expect(formatMaterialTonnes(15325)).toBe('15.33');
    expect(formatMaterialTonnes(1234560)).toBe('1,234.56');
  });

  it('formats single-day and multi-day range labels', () => {
    expect(rangeText('2026-12-06', '2026-12-06')).toBe('12月6日');
    expect(rangeText('2026-12-01', '2026-12-06')).toBe('12月1日—12月6日');
  });

  it('treats 00:00-02:59 as the previous business day', () => {
    expect(businessDateOf('2026-12-07T02:30:00+08:00')).toBe('2026-12-06');
    expect(businessDateOf('2026-12-07T03:00:00+08:00')).toBe('2026-12-07');
    expect(calendarDateOf('2026-12-07T02:30:00+08:00')).toBe('2026-12-07');
  });

  it('computes business today in Asia/Shanghai around the 03:00 cutover', () => {
    // 2026-12-06T18:30:00Z = 2026-12-07 02:30 北京时间
    expect(businessToday(new Date('2026-12-06T18:30:00Z'))).toBe('2026-12-06');
    // 2026-12-06T19:00:00Z = 2026-12-07 03:00 北京时间
    expect(businessToday(new Date('2026-12-06T19:00:00Z'))).toBe('2026-12-07');
  });

  it('finds the Monday of a business week', () => {
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
    expect(mondayOf('2026-12-06')).toBe('2026-11-30');
  });

  it('counts inclusive business days for daily averages', () => {
    expect(inclusiveDays('2026-12-08', '2026-12-08')).toBe(1);
    expect(inclusiveDays('2026-12-07', '2026-12-08')).toBe(2);
    expect(inclusiveDays('2026-12-01', '2026-12-08')).toBe(8);
  });

  it('groups by business date descending and keeps the real date on cross-day records', () => {
    const groups = groupRecords([
      {
        ticketNo: 'T2',
        issuedAt: '2026-12-07T02:30:00+08:00',
        plate: '晋J·22222',
        partyCode: 'C2',
        partyName: '',
        netMilliTonne: 15500,
      },
      {
        ticketNo: 'T1',
        issuedAt: '2026-12-05T09:10:00+08:00',
        plate: '晋J·11111',
        partyCode: 'C1',
        partyName: '牧原养殖',
        netMilliTonne: 12000,
      },
    ]);

    expect(groups.map((group) => group.date)).toEqual(['2026-12-06', '2026-12-05']);
    expect(groups[0]?.total).toBe('15.50');
    expect(groups[0]?.records[0]?.time).toBe('12月7日 02:30');
    expect(groups[0]?.records[0]?.customer).toBe('—');
  });

  it('groups by calendar date when requested', () => {
    const groups = groupRecords(
      [
        {
          ticketNo: 'T2',
          issuedAt: '2026-12-07T02:30:00+08:00',
          plate: '晋J·22222',
          partyCode: 'C2',
          partyName: '客户二',
          netMilliTonne: 15500,
        },
        {
          ticketNo: 'T1',
          issuedAt: '2026-12-07T09:10:00+08:00',
          plate: '晋J·11111',
          partyCode: 'C1',
          partyName: '客户一',
          netMilliTonne: 12000,
        },
      ],
      'calendar',
    );

    expect(groups.length).toBe(1);
    expect(groups[0]?.date).toBe('2026-12-07');
    expect(groups[0]?.records.map((record) => record.time)).toEqual(['02:30', '09:10']);
  });

  it('filters records outside the requested business range and recomputes the summary', () => {
    const records = [
      {
        ticketNo: 'T1',
        issuedAt: '2026-12-07T02:15:00+08:00',
        plate: '晋J·00001',
        partyCode: 'C1',
        partyName: '',
        netMilliTonne: 9800,
      },
      {
        ticketNo: 'T2',
        issuedAt: '2026-12-07T08:15:00+08:00',
        plate: '晋J·00002',
        partyCode: 'C1',
        partyName: '',
        netMilliTonne: 15200,
      },
      {
        ticketNo: 'T3',
        issuedAt: '2026-12-07T09:05:00+08:00',
        plate: '晋J·00003',
        partyCode: 'C1',
        partyName: '',
        netMilliTonne: 18750,
      },
      {
        ticketNo: 'T4',
        issuedAt: '2026-12-06T02:40:00+08:00',
        plate: '晋J·00004',
        partyCode: 'C1',
        partyName: '',
        netMilliTonne: 12650,
      },
    ];

    const today = filterRecordsByBusinessRange(records, '2026-12-07', '2026-12-07');
    expect(today.map((record) => record.ticketNo)).toEqual(['T2', 'T3']);
    expect(summarizeRecords(today)).toEqual({ ticketCount: 2, totalNetMilliTonne: 33950 });

    const twoDays = filterRecordsByBusinessRange(records, '2026-12-06', '2026-12-07');
    expect(twoDays.map((record) => record.ticketNo)).toEqual(['T1', 'T2', 'T3']);
  });

  it('splits per-day totals by direction and supports a fallback direction', () => {
    const groups = groupRecords(
      [
        {
          ticketNo: 'T1',
          issuedAt: '2026-12-07T09:10:00+08:00',
          plate: '晋J·11111',
          direction: 'inbound',
          partyCode: 'C1',
          partyName: '供货商一',
          netMilliTonne: 12000,
        },
        {
          ticketNo: 'T2',
          issuedAt: '2026-12-07T10:20:00+08:00',
          plate: '晋J·22222',
          direction: 'outbound',
          partyCode: 'C2',
          partyName: '客户二',
          netMilliTonne: 3500,
        },
      ],
      'calendar',
    );

    expect(groups[0]?.inbound).toEqual({ count: 1, tonnes: 12000 });
    expect(groups[0]?.outbound).toEqual({ count: 1, tonnes: 3500 });

    const fallbackGroups = groupRecords(
      [
        {
          ticketNo: 'T3',
          issuedAt: '2026-12-07T11:30:00+08:00',
          plate: '晋J·33333',
          partyCode: 'C3',
          partyName: '',
          netMilliTonne: 9800,
        },
      ],
      'calendar',
      'outbound',
    );
    expect(fallbackGroups[0]?.inbound).toEqual({ count: 0, tonnes: 0 });
    expect(fallbackGroups[0]?.outbound).toEqual({ count: 1, tonnes: 9800 });
  });

  it('handles UTC Z timestamps and uses server reportDate / byDirection when provided', () => {
    expect(businessDateOf('2026-12-06T18:30:00Z')).toBe('2026-12-06');
    expect(calendarDateOf('2026-12-06T18:30:00Z')).toBe('2026-12-07');

    const groups = groupRecords(
      [
        {
          ticketNo: 'T1',
          siteCode: 'S1',
          issuedAt: '2026-12-06T18:30:00Z',
          reportDate: '2026-12-06',
          plate: '晋J·11111',
          direction: 'outbound',
          partyCode: 'C1',
          partyName: '客户一',
          netMilliTonne: 12000,
        },
      ],
      'business',
      undefined,
      [
        {
          date: '2026-12-06',
          ticketCount: 3,
          netMilliTonne: 36000,
          byDirection: {
            inbound: { count: 0, netMilliTonne: 0 },
            outbound: { count: 3, netMilliTonne: 36000 },
          },
        },
      ],
    );
    expect(groups[0]?.date).toBe('2026-12-06');
    expect(groups[0]?.total).toBe('36.00');
    expect(groups[0]?.outbound).toEqual({ count: 3, tonnes: 36000 });
  });
});
