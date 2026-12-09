import { describe, expect, it } from 'vitest';
import { applyInvoiceQr, createInvoiceDraft, needsInvoiceReplacement } from '../src/features/finance/invoiceEntry';
import type { ParsedInvoiceQr } from '../src/features/finance/types';

const invoice: ParsedInvoiceQr = {
  invoiceType: 'VAT_NORMAL',
  invoiceCode: '014002300111',
  invoiceNo: '12345678',
  invoiceDate: '2026-11-20',
  amountExclTax: '1000.00',
};

describe('扫码录票表单', () => {
  it('首次预填不会用不含税金额填充价税合计', () => {
    const empty = createInvoiceDraft();
    expect(needsInvoiceReplacement(empty, empty, invoice)).toBe(false);
    expect(applyInvoiceQr(empty, invoice)).toMatchObject({
      ...invoice,
      totalAmount: '',
      sellerName: '',
    });
  });

  it('重复扫描同一张发票时保留人工补填的金额和销方', () => {
    const empty = createInvoiceDraft();
    const draft = { ...applyInvoiceQr(empty, invoice), totalAmount: '1130.00', sellerPartyId: 42, sellerName: '销方甲' };
    expect(needsInvoiceReplacement(draft, empty, invoice)).toBe(false);
    expect(applyInvoiceQr(draft, invoice)).toEqual(draft);
  });

  it('票号相同但发票代码不同也要确认换票，确认时清掉旧票的补填项', () => {
    const empty = createInvoiceDraft();
    const draft = { ...applyInvoiceQr(empty, invoice), totalAmount: '1130.00', sellerPartyId: 42, sellerName: '销方甲' };
    const another = { ...invoice, invoiceCode: '014002300222' };
    expect(needsInvoiceReplacement(draft, empty, another)).toBe(true);
    expect(applyInvoiceQr(draft, another)).toMatchObject({
      ...another,
      totalAmount: '',
      sellerPartyId: undefined,
      sellerName: '',
    });
  });

  it('还没填票号的人工草稿也要确认才能换成扫码结果', () => {
    const empty = createInvoiceDraft();
    expect(needsInvoiceReplacement({ ...empty, sellerPartyId: 42 }, empty, invoice)).toBe(true);
  });
});
