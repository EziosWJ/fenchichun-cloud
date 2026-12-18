import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  countPaymentsByTab,
  derivePaymentCapabilities,
  filterPaymentsByTab,
  normalizePaymentTab,
  paymentProofIds,
  paymentTotal,
} from '../../src/features/settlement/payments';
import type { Ledger, Payment } from '../../src/features/settlement/types';
import SettlementPaymentsPage from '../../src/pages/settlement/SettlementPaymentsPage';
import { renderWithProviders } from '../utils/renderWithProviders';

const api = vi.hoisted(() => ({
  ledger: vi.fn(),
  proof: vi.fn(),
  paymentEvents: vi.fn(),
  execute: vi.fn(),
  invalidateSettlementQueries: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../src/features/settlement/api', () => api);

const submittedPayment: Payment = {
  id: 301,
  party: 'P1',
  name: '客户甲',
  state: 'submitted',
  reason: '',
  remark: '微信已转尾款',
  submittedByName: '甲老板',
  createdAt: '2026-12-17T08:00:00Z',
  account: '农行尾号 8812',
  changed: false,
  lines: [
    {
      id: 11,
      site: 'S1',
      number: 'WB-11',
      plate: '晋A0001',
      party: 'P1',
      name: '客户甲',
      day: '2026-12-16',
      kg: 10000,
      cents: 10000,
      amount: 100000,
      state: '',
      overdue: false,
      paymentId: 301,
    },
  ],
  proofs: [
    { id: 501, sortOrder: 0 },
    { id: 502, sortOrder: 1 },
  ],
  transfers: [
    { id: 501, paymentId: 301, amount: 100000, serial: '', received: '' },
    { id: 502, paymentId: 301, amount: 0, serial: '', received: '' },
  ],
};

const confirmedPayment: Payment = {
  id: 302,
  party: 'P1',
  name: '客户甲',
  state: 'confirmed',
  reason: '',
  remark: '',
  submittedByName: '甲老板',
  confirmedByName: '总经理',
  confirmedAt: '2026-12-17T09:30:00Z',
  createdAt: '2026-12-17T07:00:00Z',
  changed: false,
  lines: [
    {
      id: 12,
      site: 'S1',
      number: 'WB-12',
      plate: '晋A0002',
      party: 'P1',
      name: '客户甲',
      day: '2026-12-15',
      kg: 5000,
      cents: 10000,
      amount: 50000,
      state: '',
      overdue: false,
      paymentId: 302,
    },
  ],
  proofs: [{ id: 503, sortOrder: 0 }],
  transfers: [],
};

const legacyPaidPayment: Payment = {
  id: 303,
  party: 'P2',
  name: '客户乙',
  state: 'paid',
  reason: '',
  remark: '',
  submittedByName: '乙老板',
  confirmedByName: '老财务',
  confirmedAt: '2026-12-10T10:00:00Z',
  createdAt: '2026-12-10T09:00:00Z',
  changed: false,
  lines: [
    {
      id: 13,
      site: 'S1',
      number: 'WB-13',
      plate: '晋A0003',
      party: 'P2',
      name: '客户乙',
      day: '2026-12-09',
      kg: 2000,
      cents: 10000,
      amount: 20000,
      state: '',
      overdue: false,
      paymentId: 303,
    },
  ],
  proofs: [{ id: 504, sortOrder: 0 }],
  transfers: [{ id: 504, paymentId: 303, amount: 20000, serial: 'SER-OLD-1', received: '2026-12-10' }],
};

const returnedPayment: Payment = {
  id: 304,
  party: 'P2',
  name: '客户乙',
  state: 'returned',
  reason: '截图模糊',
  remark: '',
  submittedByName: '乙老板',
  createdAt: '2026-12-12T09:00:00Z',
  changed: false,
  lines: [],
  proofs: [],
  transfers: [{ id: 505, paymentId: 304, amount: 30000, serial: '', received: '' }],
};

function makeLedger(overrides: Partial<Ledger> = {}): Ledger {
  return {
    access: { customer: false, owner: true, confirm: true, finance: false, admin: false, party: '' },
    start: '2026-12-01',
    days: 5,
    parties: [
      { code: 'P1', name: '客户甲' },
      { code: 'P2', name: '客户乙' },
    ],
    bindings: [],
    prices: [{ party: '', day: '2026-12-01', cents: 10000 }],
    tickets: [],
    payments: [submittedPayment, confirmedPayment, legacyPaidPayment, returnedPayment],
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

describe('settlement payments domain helpers', () => {
  it('groups tabs, normalizes legacy query params, and derives totals/proofs', () => {
    const all = [submittedPayment, confirmedPayment, legacyPaidPayment, returnedPayment];
    expect(countPaymentsByTab(all)).toEqual({ todo: 1, received: 2, closed: 1, all: 4 });
    expect(filterPaymentsByTab(all, 'received').map((p) => p.id)).toEqual([302, 303]);
    expect(normalizePaymentTab('paid')).toBe('received');
    expect(normalizePaymentTab('submitted')).toBe('todo');
    expect(normalizePaymentTab('review')).toBe('todo');
    expect(paymentTotal(confirmedPayment)).toBe(50000);
    expect(paymentTotal(returnedPayment)).toBe(30000);
    expect(paymentProofIds(submittedPayment)).toEqual([501, 502]);
    expect(derivePaymentCapabilities(makeLedger().access)).toEqual({
      canConfirm: true,
      canViewProof: true,
      canViewAccount: false,
    });
  });
});

describe('SettlementPaymentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.ledger.mockResolvedValue(makeLedger());
    api.proof.mockResolvedValue({ proof: 'iVBORw0KGgo=' });
    api.paymentEvents.mockResolvedValue([]);
    api.execute.mockResolvedValue({ ok: true });
  });

  it('aligns tabs with APP and allows confirm role to confirm v2 payments directly', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettlementPaymentsPage />);

    expect(await screen.findByRole('heading', { name: '收款确认' })).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: /待确认/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '已收款 (2)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '已退回/撤回 (1)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '全部 (4)' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /待审核/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /审核中/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /待处理/ })).not.toBeInTheDocument();

    // Default tab for confirm role is 待确认 -> shows #301.
    expect(screen.getByText('#301')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '确认收款' }));

    expect(await screen.findByText('微信已转尾款')).toBeInTheDocument();
    expect(screen.getByText('付款凭证（2 张）')).toBeInTheDocument();
    expect(screen.queryByText('开始审核')).not.toBeInTheDocument();
    expect(screen.queryByText('撤销下账')).not.toBeInTheDocument();

    const drawerConfirmButtons = screen.getAllByRole('button', { name: '确认收款' });
    await user.click(drawerConfirmButtons[drawerConfirmButtons.length - 1]);
    const okBtn = await screen.findByRole('button', { name: /确\s*定|OK/i });
    await user.click(okBtn);

    await waitFor(() => {
      expect(api.execute).toHaveBeenCalledWith({ action: 'confirm', paymentId: 301 });
    });
  });

  it('shows both confirmed and legacy paid records under 已收款 tab and hides confirm buttons for finance-only role', async () => {
    api.ledger.mockResolvedValue(
      makeLedger({
        access: { customer: false, owner: false, confirm: false, finance: true, admin: false, party: '' },
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<SettlementPaymentsPage />, { route: '/grain-settlement/payments?tab=paid' });

    expect(await screen.findByText('#302')).toBeInTheDocument();
    expect(screen.getByText('#303')).toBeInTheDocument();
    expect(screen.getByText('已收款')).toBeInTheDocument();
    expect(screen.getByText('已结清')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '确认收款' })).not.toBeInTheDocument();

    const viewBtns = screen.getAllByRole('button', { name: '查看' });
    await user.click(viewBtns[1]);
    expect(await screen.findByText(/SER-OLD-1/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '撤销下账' })).not.toBeInTheDocument();
  });
});
