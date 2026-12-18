import type { StatusBadgeProps } from '@/components/shared';
import type { PaymentRequest } from './types';

type PaymentStatusInput = Pick<
  PaymentRequest,
  'auditStatus' | 'payStatus' | 'invoiceStatus' | 'paidAmount' | 'invoicedAmount' | 'isOverBudget'
>;

export interface PaymentStatusSummary {
  /** 单行唯一主状态柔和徽章 */
  badge: { label: string; tone: StatusBadgeProps['tone'] };
  /** 仅存在超额或欠票异常时补充的警示徽章 */
  alertBadge?: { label: string; tone: 'danger' | 'warning' };
  /** 低调次要进度文本（替代第 2/3 个冗余胶囊） */
  secondaryText?: string;
  /** 是否允许发起催票 */
  canChaseInvoice: boolean;
}

const INVOICE_TEXT: Record<string, string> = {
  INVOICED: '发票已回齐',
  PARTIAL_INVOICED: '部分回票',
  UNINVOICED: '待回票',
  NOT_REQUIRED: '无需开票',
};

/**
 * 将付款申请三态（审批 / 付款 / 发票）降噪为主状态徽章 + 异常警示 + 低调次要说明。
 */
export function summarizePaymentRequestStatus(req: PaymentStatusInput): PaymentStatusSummary {
  let badge: { label: string; tone: StatusBadgeProps['tone'] };
  if (req.auditStatus === 'DRAFT') {
    badge = { label: '草稿', tone: 'neutral' };
  } else if (req.auditStatus === 'PENDING') {
    badge = { label: '审批中', tone: 'info' };
  } else if (req.auditStatus === 'REJECTED') {
    badge = { label: '已驳回', tone: 'danger' };
  } else if (req.auditStatus === 'WITHDRAWN') {
    badge = { label: '已撤回', tone: 'warning' };
  } else if (req.payStatus === 'PAID') {
    badge = { label: '已付清', tone: 'success' };
  } else if (req.payStatus === 'PARTIAL_PAID') {
    badge = { label: '部分付款', tone: 'warning' };
  } else {
    badge = { label: '待付款', tone: 'brand' };
  }

  const unbilled = Number(req.paidAmount) > Number(req.invoicedAmount);
  const canChaseInvoice = unbilled && req.invoiceStatus !== 'NOT_REQUIRED';

  let alertBadge: { label: string; tone: 'danger' | 'warning' } | undefined;
  if (req.isOverBudget) {
    alertBadge = { label: '超额', tone: 'danger' };
  } else if (canChaseInvoice) {
    alertBadge = { label: '欠票', tone: 'danger' };
  }

  const secondaryText =
    req.auditStatus === 'APPROVED' ? INVOICE_TEXT[req.invoiceStatus] : undefined;

  return {
    badge,
    alertBadge,
    secondaryText,
    canChaseInvoice,
  };
}
