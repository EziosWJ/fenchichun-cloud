import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettlementOpeningPage from '../../src/pages/settlement/SettlementOpeningPage';
import type { Ledger, Ticket } from '../../src/features/settlement/types';
import { renderWithProviders } from '../utils/renderWithProviders';

const api = vi.hoisted(() => ({
  ledger: vi.fn(),
  execute: vi.fn(),
  invalidateSettlementQueries: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../src/features/settlement/api', () => api);

const openingPaidTicket: Ticket = {
  id: 101,
  site: 'S1',
  number: 'WB-101',
  plate: '晋A0001',
  party: 'P1',
  name: '客户甲',
  day: '2025-01-01',
  kg: 10000,
  cents: 10000,
  amount: 100000,
  state: 'paid',
  overdue: false,
  paymentId: 88,
};

const openingOpenTicket: Ticket = {
  id: 102,
  site: 'S1',
  number: 'WB-102',
  plate: '晋A0002',
  party: 'P1',
  name: '客户甲',
  day: '2025-01-02',
  kg: 8000,
  cents: 10000,
  amount: 80000,
  state: 'open',
  overdue: false,
  paymentId: 0,
};

const extraHistoryTicket: Ticket = {
  id: 103,
  site: 'S1',
  number: 'WB-103',
  plate: '晋A0003',
  party: 'P1',
  name: '客户甲',
  day: '2025-01-02',
  kg: 5000,
  cents: 10000,
  amount: 50000,
  state: 'open',
  overdue: false,
  paymentId: 0,
};

function makeLedger(overrides: Partial<Ledger> = {}): Ledger {
  return {
    access: { customer: false, owner: false, confirm: false, finance: true, admin: false, party: '' },
    start: '2025-01-03',
    startInfo: {
      day: '2025-01-03',
      startedBy: '财务小张',
      startedAt: '2025-01-03T08:00:00Z',
      maxDay: '2025-01-05',
      openingCount: 2,
      openingKg: 18000,
    },
    days: 5,
    parties: [{ code: 'P1', name: '客户甲' }],
    bindings: [],
    prices: [{ party: '', day: '2025-01-01', cents: 10000 }],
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

describe('SettlementOpeningPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.execute.mockResolvedValue({ ok: true });
    api.ledger.mockImplementation((params: Record<string, unknown>) => {
      if (params.opening) {
        return Promise.resolve(makeLedger({ tickets: [openingPaidTicket, openingOpenTicket] }));
      }
      if (params.history) {
        return Promise.resolve(
          makeLedger({ tickets: [openingPaidTicket, openingOpenTicket, extraHistoryTicket] }),
        );
      }
      return Promise.resolve(makeLedger());
    });
  });

  it('allows finance to edit payment days in-place without jumping to system config', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettlementOpeningPage />);

    expect(await screen.findByText('5 天')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '修改' }));

    const input = screen.getByLabelText('付款账期（天）');
    fireEvent.change(input, { target: { value: '12' } });
    await user.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(api.execute).toHaveBeenCalledWith({ action: 'set_days', days: 12 });
    });
  });

  it('allows adjusting start day and opening tickets while locking paid opening rows', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettlementOpeningPage />);

    const adjustBtn = await screen.findByRole('button', { name: '调整启用日与期初' });
    await waitFor(() => expect(adjustBtn).not.toBeDisabled());
    await user.click(adjustBtn);

    expect(await screen.findByText(/最晚可调至 2025-01-05/)).toBeInTheDocument();
    expect(await screen.findByText('WB-103')).toBeInTheDocument();

    const paidRow = screen.getByText('WB-101').closest('tr');
    const openRow = screen.getByText('WB-102').closest('tr');
    const extraRow = screen.getByText('WB-103').closest('tr');
    const paidCheckbox = paidRow?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    const openCheckbox = openRow?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    const extraCheckbox = extraRow?.querySelector('input[type="checkbox"]') as HTMLInputElement;

    expect(paidCheckbox.checked).toBe(true);
    expect(paidCheckbox.disabled).toBe(true);
    expect(openCheckbox.checked).toBe(true);
    expect(openCheckbox.disabled).toBe(false);
    expect(extraCheckbox.checked).toBe(false);

    // Uncheck unpaid opening ticket 102 and check candidate ticket 103.
    await user.click(openCheckbox);
    await user.click(extraCheckbox);

    await user.click(screen.getByRole('button', { name: '保存调整' }));
    const confirmBtn = await screen.findByRole('button', { name: /确\s*定|OK/i });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(api.execute).toHaveBeenCalledWith({
        action: 'update_start',
        day: '2025-01-03',
        tickets: [101, 103],
      });
    });
  });
});
