import { Tag } from 'antd';
import type { AccountType, AuditStatus, InvoiceStatus, InvoiceType, PayStatus, PaymentMethod } from './types';

export const AUDIT_STATUS_META: Record<AuditStatus, { label: string; color: string }> = {
  DRAFT: { label: '草稿', color: 'default' },
  PENDING: { label: '待审批', color: 'processing' },
  APPROVED: { label: '已通过', color: 'success' },
  REJECTED: { label: '已驳回', color: 'error' },
  WITHDRAWN: { label: '已撤回', color: 'warning' },
};

export const PAY_STATUS_META: Record<PayStatus, { label: string; color: string }> = {
  UNPAID: { label: '未付款', color: 'default' },
  PARTIAL_PAID: { label: '部分付款', color: 'warning' },
  PAID: { label: '已付清', color: 'success' },
};

export const INVOICE_STATUS_META: Record<InvoiceStatus, { label: string; color: string }> = {
  UNINVOICED: { label: '未回票', color: 'error' },
  PARTIAL_INVOICED: { label: '部分回票', color: 'warning' },
  INVOICED: { label: '已回齐', color: 'success' },
  NOT_REQUIRED: { label: '无需开票', color: 'default' },
};

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  BANK_CURRENT: '银行活期户',
  CASH: '现金户',
  ACCEPTANCE_BILL: '承兑票据户',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  BANK_TRANSFER: '银行转账',
  CASH: '现金支付',
  ACCEPTANCE_BILL: '银行承兑汇票',
};

export const INVOICE_TYPE_LABELS: Record<InvoiceType, string> = {
  VAT_SPECIAL: '增值税专票',
  VAT_NORMAL: '增值税普票',
  VAT_DIGITAL_SPECIAL: '数电专票',
  VAT_DIGITAL_NORMAL: '数电普票',
  OTHER: '其他票据',
};

export function AuditStatusTag({ status }: { status: AuditStatus }) {
  const meta = AUDIT_STATUS_META[status] ?? { label: status, color: 'default' };
  return <Tag color={meta.color}>{meta.label}</Tag>;
}

export function PayStatusTag({ status }: { status: PayStatus }) {
  const meta = PAY_STATUS_META[status] ?? { label: status, color: 'default' };
  return <Tag color={meta.color}>{meta.label}</Tag>;
}

export function InvoiceStatusTag({ status }: { status: InvoiceStatus }) {
  const meta = INVOICE_STATUS_META[status] ?? { label: status, color: 'default' };
  return <Tag color={meta.color}>{meta.label}</Tag>;
}

export function formatMoney(val: string | number | undefined | null): string {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return '0.00';
  return num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
