import { describe, expect, it } from 'vitest';
import {
  businessDateOf,
  businessToday,
  calendarDateOf,
  formatDistillerTonnes,
  groupRecords,
  mondayOf,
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

  it('groups by business date ascending and keeps the real date on cross-day records', () => {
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

    expect(groups.map((group) => group.date)).toEqual(['2026-12-05', '2026-12-06']);
    expect(groups[1]?.total).toBe('15.50');
    expect(groups[1]?.records[0]?.time).toBe('12月7日 02:30');
    expect(groups[1]?.records[0]?.customer).toBe('—');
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
});
