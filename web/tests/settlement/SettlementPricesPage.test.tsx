import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Ledger, PriceRecord } from '../../src/features/settlement/types';
import SettlementPricesPage from '../../src/pages/settlement/SettlementPricesPage';
import { renderWithProviders } from '../utils/renderWithProviders';

const api = vi.hoisted(() => ({
  ledger: vi.fn(),
  priceHistory: vi.fn(),
}));

vi.mock('../../src/features/settlement/api', () => api);

vi.mock('../../src/features/weighbridge/time', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/weighbridge/time')>();
  return {
    ...actual,
    beijingBusinessToday: () => '2026-12-17',
  };
});

function makeLedger(overrides: Partial<Ledger> = {}): Ledger {
  return {
    access: { customer: false, owner: true, confirm: false, finance: false, admin: false, party: '' },
    start: '2026-12-01',
    days: 5,
    parties: [
      { code: 'P1', name: '客户甲' },
      { code: 'P2', name: '客户乙' },
    ],
    bindings: [],
    prices: [
      { party: '', day: '2026-12-15', cents: 30000 },
      { party: '', day: '2026-12-17', cents: 32000 },
      { party: '', day: '2026-12-20', cents: 33000 },
      { party: 'P1', day: '2026-12-16', cents: 31000 },
      { party: 'P1', day: '2026-12-25', cents: 35000 },
    ],
    tickets: [],
    payments: [],
    summary: [],
    total: {
      party: '',
      name: '合计',
      count: 0,
      kg: 0,
      unpriced: 0,
      openKg: 0,
      open: 0,
      pendingKg: 0,
      pending: 0,
      paidKg: 0,
      paid: 0,
      overdueKg: 0,
      overdue: 0,
      received: 0,
    },
    ...overrides,
  };
}

const historyRows: PriceRecord[] = [
  {
    id: 3,
    party: '',
    day: '2026-12-17',
    cents: 32000,
    createdAt: '2026-12-17T02:00:00Z',
    createdBy: '总经理',
  },
  {
    id: 2,
    party: 'P1',
    day: '2026-12-16',
    cents: 31000,
    createdAt: '2026-12-16T02:00:00Z',
    createdBy: '总经理',
  },
];

describe('SettlementPricesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.ledger.mockResolvedValue(makeLedger());
    api.priceHistory.mockResolvedValue({
      items: historyRows,
      total: 245,
      page: 1,
      pageSize: 15,
    });
  });

  it('shows effective price intervals with status and lookup result without the old day presets', async () => {
    renderWithProviders(<SettlementPricesPage />, {
      route: '/grain-settlement/prices?party=P1&from=2026-12-16&to=2026-12-17&lookupDay=2026-12-16',
    });

    expect(await screen.findByRole('heading', { name: '价格查询' })).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: '生效价区间' })).toBeInTheDocument();
    expect(screen.queryByText('近 7 天')).not.toBeInTheDocument();
    expect(screen.queryByText('近 14 天')).not.toBeInTheDocument();
    expect(screen.queryByText('按日生效价对照')).not.toBeInTheDocument();

    expect(await screen.findByText('2026-12-16 ~ 2026-12-24')).toBeInTheDocument();
    expect(screen.getByText('当前生效')).toBeInTheDocument();
    expect(screen.getByText('9 天')).toBeInTheDocument();
    expect(screen.queryByText('2026-12-25 起')).not.toBeInTheDocument();
    expect(screen.queryByText('2026-12-15 ~ 2026-12-15')).not.toBeInTheDocument();

    const lookup = screen.getByTestId('price-lookup-result');
    expect(within(lookup).getByText('2026-12-16')).toBeInTheDocument();
    expect(within(lookup).getByText('¥310.00 / 吨')).toBeInTheDocument();
    expect(within(lookup).getByText('专属价')).toBeInTheDocument();
    expect(within(lookup).getByText('生效起始日 2026-12-16')).toBeInTheDocument();
  });

  it('shows unpriced lookup state for a date before any price applies', async () => {
    renderWithProviders(<SettlementPricesPage />, {
      route: '/grain-settlement/prices?party=P1&lookupDay=2026-12-01',
    });

    const lookup = await screen.findByTestId('price-lookup-result');
    expect(within(lookup).getByText('2026-12-01')).toBeInTheDocument();
    expect(within(lookup).getByText('未定价')).toBeInTheDocument();
  });

  it('filters and paginates full price history from the server with an accurate total', async () => {
    const { container } = renderWithProviders(<SettlementPricesPage />, {
      route: '/grain-settlement/prices?tab=history&historyScope=uniform&historyFrom=2026-12-01&historyTo=2026-12-31',
    });

    expect(await screen.findByRole('tab', { name: '历史调价记录 (245)' })).toBeInTheDocument();
    await waitFor(() => {
      expect(api.priceHistory).toHaveBeenCalled();
    });
    const firstCall = api.priceHistory.mock.calls[0][0] as Record<string, unknown>;
    expect(firstCall).toMatchObject({
      scope: 'uniform',
      from: '2026-12-01',
      to: '2026-12-31',
      page: 1,
      pageSize: 15,
    });
    expect(firstCall.party).toBeUndefined();

    const panel = screen.getByRole('tabpanel');
    expect(await within(panel).findByText('¥320.00')).toBeInTheDocument();
    expect(within(panel).getByText('¥310.00')).toBeInTheDocument();
    expect(within(panel).getByText('共 245 条')).toBeInTheDocument();

    const nextButton = panel.querySelector('.ant-pagination-next button');
    expect(nextButton).not.toBeNull();
    fireEvent.click(nextButton!);
    await waitFor(() => {
      expect(api.priceHistory).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2, pageSize: 15, scope: 'uniform' }),
      );
    });

    const user = userEvent.setup();
    await user.click(within(panel).getByRole('button', { name: '重置' }));
    await waitFor(() => {
      const last = api.priceHistory.mock.calls[api.priceHistory.mock.calls.length - 1][0] as Record<
        string,
        unknown
      >;
      expect(last.scope).toBeUndefined();
      expect(last.party).toBeUndefined();
      expect(last.from).toBeUndefined();
      expect(last.to).toBeUndefined();
      expect(last.page).toBe(1);
    });
    expect(container.querySelector('.ant-pagination-next')).not.toBeNull();
  });
});
