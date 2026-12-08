import { describe, expect, it } from 'vitest';
import { parseVatInvoiceQr } from '../src/features/finance/invoiceQrParser';

describe('parseVatInvoiceQr', () => {
  it('解析增值税普通发票二维码', () => {
    const parsed = parseVatInvoiceQr('01,04,014002300111,12345678,1000.5,20261120,123456,ABCD,');
    expect(parsed).toEqual({
      invoiceType: 'VAT_NORMAL',
      invoiceCode: '014002300111',
      invoiceNo: '12345678',
      amountExclTax: '1000.50',
      invoiceDate: '2026-11-20',
    });
  });

  it('解析数电专票二维码（发票代码为空，20位发票号码）', () => {
    const parsed = parseVatInvoiceQr('01,31,,26142000000012345678,40000.00,20261201,,');
    expect(parsed).toEqual({
      invoiceType: 'VAT_DIGITAL_SPECIAL',
      invoiceCode: '',
      invoiceNo: '26142000000012345678',
      amountExclTax: '40000.00',
      invoiceDate: '2026-12-01',
    });
  });

  it('非标准字符串安全返回 null', () => {
    expect(parseVatInvoiceQr('https://example.com/qr')).toBeNull();
    expect(parseVatInvoiceQr('')).toBeNull();
  });
});
