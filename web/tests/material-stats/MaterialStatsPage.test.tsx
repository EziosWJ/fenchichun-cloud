import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import MaterialStatsPage, {
  OTHER_MATERIALS_STATS_CONFIG,
  WOOD_CHIPS_STATS_CONFIG,
} from '../../src/pages/material-stats/MaterialStatsPage';
import { renderWithProviders } from '../utils/renderWithProviders';

const api = vi.hoisted(() => ({ materialStats: vi.fn() }));
vi.mock('../../src/features/material-stats/api', () => api);

describe('MaterialStatsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('双向报表仅发单次请求且不传硬编码物料编码，并正确消费 byDirection', async () => {
    api.materialStats.mockResolvedValue({
      from: '2026-11-24',
      to: '2026-11-24',
      dateMode: 'calendar',
      timeZone: 'Asia/Shanghai',
      totalNetMilliTonne: 55000,
      ticketCount: 2,
      byDirection: {
        inbound: { count: 1, netMilliTonne: 30000 },
        outbound: { count: 1, netMilliTonne: 25000 },
      },
      days: [
        {
          date: '2026-11-24',
          ticketCount: 2,
          netMilliTonne: 55000,
          byDirection: {
            inbound: { count: 1, netMilliTonne: 30000 },
            outbound: { count: 1, netMilliTonne: 25000 },
          },
        },
      ],
      records: [
        {
          reportDate: '2026-11-24',
          ticketNo: 'T001',
          siteCode: 'F001',
          issuedAt: '2026-11-24T08:10:00+08:00',
          plate: '晋A11111',
          materialCode: 'C-M-0001',
          materialName: '高粱',
          direction: 'inbound',
          partyCode: 'P1',
          partyName: '供货商甲',
          netMilliTonne: 30000,
        },
        {
          reportDate: '2026-11-24',
          ticketNo: 'T002',
          siteCode: 'F002',
          issuedAt: '2026-11-24T10:20:00+08:00',
          plate: '晋A22222',
          materialCode: 'C-M-0001',
          materialName: '高粱',
          direction: 'outbound',
          partyCode: 'P2',
          partyName: '客户乙',
          netMilliTonne: 25000,
        },
      ],
      parties: [
        { code: 'P1', name: '供货商甲' },
        { code: 'P2', name: '客户乙' },
      ],
    });

    renderWithProviders(<MaterialStatsPage config={OTHER_MATERIALS_STATS_CONFIG} />, {
      route: '/material-stats/other',
    });

    expect((await screen.findAllByText('55.00')).length).toBeGreaterThan(0);
    expect(screen.getByText('晋A11111')).toBeInTheDocument();
    expect(screen.getByText('晋A22222')).toBeInTheDocument();

    expect(api.materialStats).toHaveBeenCalledTimes(1);
    const calledParams = api.materialStats.mock.calls[0][0];
    expect(calledParams).toMatchObject({
      report: 'grain',
      dateMode: 'calendar',
      period: 'range',
      includeRecords: true,
    });
    expect(calledParams).not.toHaveProperty('materialCodes');
    expect(calledParams).not.toHaveProperty('excludeMaterialCodes');
  });

  it('同号多厂记录使用 siteCode + ticketNo 区分行键，不丢失或冲突', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.materialStats.mockResolvedValue({
      from: '2026-11-24',
      to: '2026-11-24',
      dateMode: 'calendar',
      totalNetMilliTonne: 40000,
      ticketCount: 2,
      byDirection: {
        inbound: { count: 2, netMilliTonne: 40000 },
        outbound: { count: 0, netMilliTonne: 0 },
      },
      days: [{ date: '2026-11-24', ticketCount: 2, netMilliTonne: 40000 }],
      records: [
        {
          reportDate: '2026-11-24',
          ticketNo: 'SAME-01',
          siteCode: 'F001',
          issuedAt: '2026-11-24T01:10:00Z',
          plate: '晋A00001',
          direction: 'inbound',
          partyCode: 'P1',
          partyName: '一厂供货商',
          netMilliTonne: 18000,
        },
        {
          reportDate: '2026-11-24',
          ticketNo: 'SAME-01',
          siteCode: 'F002',
          issuedAt: '2026-11-24T02:20:00Z',
          plate: '晋A00002',
          direction: 'inbound',
          partyCode: 'P2',
          partyName: '二厂供货商',
          netMilliTonne: 22000,
        },
      ],
      parties: [],
    });

    renderWithProviders(<MaterialStatsPage config={WOOD_CHIPS_STATS_CONFIG} />, {
      route: '/material-stats/wood-chips',
    });

    expect(await screen.findByText('晋A00001')).toBeInTheDocument();
    expect(screen.getByText('晋A00002')).toBeInTheDocument();
    expect(screen.getByText('09:10')).toBeInTheDocument();
    expect(screen.getByText('10:20')).toBeInTheDocument();
    const keyErrors = errorSpy.mock.calls.filter((call) =>
      String(call[0]).includes('same key'),
    );
    expect(keyErrors).toHaveLength(0);
    errorSpy.mockRestore();
  });
});
