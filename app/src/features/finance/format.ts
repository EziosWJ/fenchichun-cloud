export type BadgeTone = 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'offline' | 'neutral';

export function fmtMoney(val: string | number | undefined | null): string {
  const num = Number(val ?? 0);
  return Number.isFinite(num)
    ? num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';
}

export function fmtDateTime(val?: string | null): string {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  if (d.getFullYear() <= 1970) return '-';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  BANK_CURRENT: '银行活期户',
  CASH: '现金户',
  ACCEPTANCE_BILL: '承兑票据户',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  BANK_TRANSFER: '银行转账',
  CASH: '现金支付',
  ACCEPTANCE_BILL: '承兑汇票',
};

export const TXN_TYPE_META: Record<string, { label: string; tone: BadgeTone; sign: '+' | '-' | '' }> = {
  OPENING: { label: '期初建账', tone: 'neutral', sign: '' },
  PAYMENT: { label: '实付支出', tone: 'danger', sign: '-' },
  REVERSAL: { label: '红冲回滚', tone: 'warning', sign: '+' },
  RECEIPT: { label: '收款入账', tone: 'success', sign: '+' },
  TRANSFER_IN: { label: '内部调入', tone: 'info', sign: '+' },
  TRANSFER_OUT: { label: '内部调出', tone: 'warning', sign: '-' },
};

export const WORKFLOW_TASK_STATUS_META: Record<string, { label: string; tone: BadgeTone }> = {
  PENDING: { label: '待审批', tone: 'info' },
  APPROVED: { label: '已通过', tone: 'success' },
  REJECTED: { label: '已驳回', tone: 'danger' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
};

export const BOOKKEEPING_STATUS_META: Record<string, { label: string; tone: BadgeTone }> = {
  UNCONFIRMED: { label: '待确认记账', tone: 'warning' },
  CONFIRMED: { label: '已记账锁定', tone: 'success' },
};

export const CONTRACT_STATUS_META: Record<string, { label: string; tone: BadgeTone }> = {
  ACTIVE: { label: '执行中', tone: 'info' },
  COMPLETED: { label: '已完结', tone: 'success' },
  TERMINATED: { label: '已终止', tone: 'danger' },
};
