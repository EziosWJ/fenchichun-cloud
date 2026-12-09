import type { InvoiceType, ParsedInvoiceQr } from './types';

export interface InvoiceDraft {
  invoiceType: InvoiceType;
  invoiceCode: string;
  invoiceNo: string;
  invoiceDate: string;
  amountExclTax: string;
  totalAmount: string;
  sellerPartyId?: number;
  sellerName: string;
}

export function createInvoiceDraft(): InvoiceDraft {
  return {
    invoiceType: 'VAT_SPECIAL',
    invoiceCode: '',
    invoiceNo: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    amountExclTax: '',
    totalAmount: '',
    sellerPartyId: undefined,
    sellerName: '',
  };
}

function isSameInvoice(draft: InvoiceDraft, parsed: ParsedInvoiceQr): boolean {
  return draft.invoiceNo.trim() === parsed.invoiceNo && draft.invoiceCode.trim() === parsed.invoiceCode;
}

export function needsInvoiceReplacement(
  draft: InvoiceDraft,
  initialDraft: InvoiceDraft,
  parsed: ParsedInvoiceQr,
): boolean {
  return !isSameInvoice(draft, parsed) &&
    (Object.keys(initialDraft) as (keyof InvoiceDraft)[]).some((field) => draft[field] !== initialDraft[field]);
}

export function applyInvoiceQr(draft: InvoiceDraft, parsed: ParsedInvoiceQr): InvoiceDraft {
  const sameInvoice = isSameInvoice(draft, parsed);
  const { invoiceType, invoiceCode, invoiceNo, invoiceDate, amountExclTax } = parsed;
  return {
    invoiceType,
    invoiceCode,
    invoiceNo,
    invoiceDate,
    amountExclTax,
    totalAmount: sameInvoice ? draft.totalAmount : '',
    sellerPartyId: sameInvoice ? draft.sellerPartyId : undefined,
    sellerName: sameInvoice ? draft.sellerName : '',
  };
}
