import { describe, expect, it } from 'vitest';
import {
  formatDayLabel,
  groupTicketsByDay,
  ticketMoment,
} from '@/features/weighbridge/display';
import type { TicketResult } from '@/features/weighbridge/types';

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

  it('groups by weighing date descending and sums the daily net weight', () => {
    const groups = groupTicketsByDay([
      makeTicket('T1', { secondWeighedAt: '2026-12-08T14:32:00+08:00', finalNet: '19.450' }),
      makeTicket('T2', { secondWeighedAt: '2026-12-08T13:50:00+08:00', finalNet: '31.750' }),
      makeTicket('T3', { secondWeighedAt: '2026-12-07T16:20:00+08:00', finalNet: '28.600' }),
    ]);

    expect(groups.map((group) => group.date)).toEqual(['2026-12-08', '2026-12-07']);
    expect(groups[0]).toMatchObject({ count: 2, netTons: '51.20' });
    expect(groups[1]).toMatchObject({ count: 1, netTons: '28.60' });
  });
});
