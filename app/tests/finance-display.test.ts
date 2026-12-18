import { describe, expect, it } from 'vitest';
import { summarizePaymentRequestStatus } from '@/features/finance/display';

describe('finance display status summary', () => {
  it('shows single primary badge for pending approval without redundant invoice noise', () => {
    const res = summarizePaymentRequestStatus({
      auditStatus: 'PENDING',
      payStatus: 'UNPAID',
      invoiceStatus: 'UNINVOICED',
      paidAmount: '0',
      invoicedAmount: '0',
      isOverBudget: false,
    });

    expect(res.badge).toEqual({ label: '审批中', tone: 'info' });
    expect(res.alertBadge).toBeUndefined();
    expect(res.secondaryText).toBeUndefined();
    expect(res.canChaseInvoice).toBe(false);
  });

  it('surfaces unbilled alert badge and chase flag when paid exceeds invoiced', () => {
    const res = summarizePaymentRequestStatus({
      auditStatus: 'APPROVED',
      payStatus: 'PAID',
      invoiceStatus: 'PARTIAL_INVOICED',
      paidAmount: '10000',
      invoicedAmount: '4000',
      isOverBudget: false,
    });

    expect(res.badge).toEqual({ label: '已付清', tone: 'success' });
    expect(res.alertBadge).toEqual({ label: '欠票', tone: 'danger' });
    expect(res.secondaryText).toBe('部分回票');
    expect(res.canChaseInvoice).toBe(true);
  });

  it('does not flag unbilled when invoice is not required', () => {
    const res = summarizePaymentRequestStatus({
      auditStatus: 'APPROVED',
      payStatus: 'PAID',
      invoiceStatus: 'NOT_REQUIRED',
      paidAmount: '5000',
      invoicedAmount: '0',
      isOverBudget: false,
    });

    expect(res.alertBadge).toBeUndefined();
    expect(res.secondaryText).toBe('无需开票');
    expect(res.canChaseInvoice).toBe(false);
  });

  it('prioritizes over-budget alert badge when over budget', () => {
    const res = summarizePaymentRequestStatus({
      auditStatus: 'PENDING',
      payStatus: 'UNPAID',
      invoiceStatus: 'UNINVOICED',
      paidAmount: '0',
      invoicedAmount: '0',
      isOverBudget: true,
    });

    expect(res.alertBadge).toEqual({ label: '超额', tone: 'danger' });
  });
});
