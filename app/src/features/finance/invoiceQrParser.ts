import type { InvoiceType, ParsedInvoiceQr } from './types';

const TYPE_MAP: Record<string, InvoiceType> = {
  '01': 'VAT_SPECIAL',
  '02': 'VAT_SPECIAL',
  '03': 'VAT_SPECIAL',
  '04': 'VAT_NORMAL',
  '10': 'VAT_NORMAL',
  '11': 'VAT_NORMAL',
  '31': 'VAT_DIGITAL_SPECIAL',
  '32': 'VAT_DIGITAL_NORMAL',
};

/**
 * 解析国内增值税纸票/电票/数电票标准逗号分隔二维码。
 * 示例：01,04,014002300111,12345678,1000.00,20261120,12345678901234567890,ABCD,
 */
export function parseVatInvoiceQr(raw: string): ParsedInvoiceQr | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const parts = trimmed.split(',');
  if (parts.length < 6) return null;

  const typeCode = parts[1]?.trim() ?? '';
  const invoiceCode = parts[2]?.trim() ?? '';
  const invoiceNo = parts[3]?.trim() ?? '';
  const rawAmount = parts[4]?.trim() ?? '';
  const rawDate = parts[5]?.trim() ?? '';

  const invoiceType = TYPE_MAP[typeCode];
  if (!invoiceType || !/^\d{6,20}$/.test(invoiceNo)) {
    return null;
  }

  if (!/^\d+(\.\d{1,2})?$/.test(rawAmount) || Number(rawAmount) <= 0) {
    return null;
  }

  let invoiceDate = '';
  if (/^\d{8}$/.test(rawDate)) {
    invoiceDate = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    invoiceDate = rawDate;
  } else {
    return null;
  }

  return {
    invoiceType,
    invoiceCode,
    invoiceNo,
    amountExclTax: Number(rawAmount).toFixed(2),
    invoiceDate,
  };
}
