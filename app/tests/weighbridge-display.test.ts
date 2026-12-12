import { describe, expect, it, vi } from 'vitest';
import {
  formatDayLabel,
  groupTicketsByDay,
  ticketMoment,
} from '@/features/weighbridge/display';
import { countActiveFilters, type TicketResult } from '@/features/weighbridge/types';

vi.mock('react-native', () => ({
  AppState: {
    addEventListener: () => ({ remove: () => {} }),
  },
}));

function makeTicket(
  ticketNo: string,
  partial: Partial<TicketResult['ticket']> = {},
): TicketResult {
  return {
    siteCode: 'SITE01',
    status: 'valid',
    ticket: {
      ticketNo,
      plate: '晋K66666',
      direction: 'inbound',
      materialCode: 'C-M-0001',
      materialName: '大麦',
      partyName: '安庆智坤粮油有限公司',
      firstConfirmedAt: '2026-12-08T07:00:00+08:00',
      secondConfirmedAt: '2026-12-08T08:00:00+08:00',
      issuedAt: '2026-12-08T08:10:00+08:00',
      originalGross: '32.650',
      originalTare: '13.200',
      finalGross: '32.650',
      finalTare: '13.200',
      finalNet: '19.450',
      ...partial,
    },
  };
}

describe('features/weighbridge/display', () => {
  it('uses the return weighing time first and labels it 回磅', () => {
    const moment = ticketMoment(
      makeTicket('T1', {
        firstWeighedAt: '2026-12-08T05:30:00+08:00',
        secondWeighedAt: '2026-12-08T06:20:00+08:00',
      }).ticket,
    );
    expect(moment).toMatchObject({
      date: '2026-12-08',
      time: '06:20',
      label: '回磅',
    });
  });

  it('falls back to first weighing and then issued time without inventing data', () => {
    const first = ticketMoment(
      makeTicket('T2', {
        firstWeighedAt: '2026-12-08T05:30:00+08:00',
        secondConfirmedAt: '0001-01-01T00:00:00Z',
      }).ticket,
    );
    expect(first.label).toBe('首磅');
    expect(first.time).toBe('05:30');

    const issued = ticketMoment(
      makeTicket('T3', {
        firstWeighedAt: undefined,
        secondWeighedAt: undefined,
        firstConfirmedAt: '0001-01-01T00:00:00Z',
        secondConfirmedAt: '0001-01-01T00:00:00Z',
      }).ticket,
    );
    expect(issued.label).toBe('出单');
    expect(issued.time).toBe('08:10');
  });

  it('formats date groups with weekday and zero-padded day', () => {
    expect(formatDayLabel('2026-12-08')).toBe('12月08日 周二');
    expect(formatDayLabel('2026-12-07')).toBe('12月07日 周一');
  });

  it('groups by issuedAt Beijing date descending, excludes void from valid totals, and prefers server days', () => {
    const items: TicketResult[] = [
      makeTicket('T1', { issuedAt: '2026-12-08T14:32:00+08:00', finalNet: '19.450' }),
      makeTicket('T2', { issuedAt: '2026-12-08T13:50:00+08:00', finalNet: '31.750' }),
      {
        ...makeTicket('T_VOID', { issuedAt: '2026-12-08T15:00:00+08:00', finalNet: '10.000' }),
        status: 'void',
      },
      // 2026-12-07T15:20:00Z == 2026-12-07 23:20 +08:00
      makeTicket('T3', { issuedAt: '2026-12-07T15:20:00Z', finalNet: '28.600' }),
    ];

    // 旧服务端未返回 days 且未证明已全量加载时，不展示局部日合计。
    const partialLegacy = groupTicketsByDay(items);
    expect(partialLegacy.map((group) => group.date)).toEqual(['2026-12-08', '2026-12-07']);
    expect(partialLegacy[0]).toMatchObject({
      summaryAvailable: false,
      count: null,
      voidCount: null,
      netTons: null,
    });

    // 旧服务端未返回 days 但已明确全量加载完成时，才本地汇总且排除作废单。
    const fullLegacy = groupTicketsByDay(items, undefined, { allLoaded: true });
    expect(fullLegacy[0]).toMatchObject({
      summaryAvailable: true,
      count: 2,
      voidCount: 1,
      netTons: '51.20',
    });
    expect(fullLegacy[1]).toMatchObject({
      summaryAvailable: true,
      count: 1,
      voidCount: 0,
      netTons: '28.60',
    });

    const withServerDays = groupTicketsByDay(items, [
      {
        date: '2026-12-08',
        validCount: 10,
        voidCount: 2,
        inbound: { count: 6, netMilliTonne: 120000 },
        outbound: { count: 4, netMilliTonne: 80000 },
      },
    ]);
    expect(withServerDays[0]).toMatchObject({
      summaryAvailable: true,
      count: 10,
      voidCount: 2,
      netTons: '200.00',
    });
  });

  it('counts independent filter combinations accurately', () => {
    expect(countActiveFilters({})).toBe(0);
    expect(
      countActiveFilters({
        direction: 'inbound',
        status: 'valid',
        entryType: 'manual_supplement',
        siteCode: 'SITE01',
      }),
    ).toBe(4);
  });
});
