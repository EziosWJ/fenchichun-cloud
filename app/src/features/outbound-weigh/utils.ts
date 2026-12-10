import type {
  HistoryItemView,
  HistoryRange,
  HistoryWeighing,
  OutboundHold,
  OutboundPrintAttempt,
  OutboundPrintStatus,
  OutboundWeighing,
  PrintAttemptView,
  QrView,
} from './types';

export const HISTORY_RANGE_LABELS: Record<HistoryRange, string> = {
  today: '今天',
  '7d': '近7天',
  '30d': '近30天',
  '3m': '近三个月',
  custom: '自定义',
};

const HIDDEN_HISTORY_STATUSES = new Set(['cancelled', 'terminated']);

const PRINT_STATUS_LABELS: Record<string, string> = {
  unprinted: '未打印',
  printing: '打印中',
  printed: '已打印',
  failed: '打印失败',
  unknown: '结果未知',
};

const PRINT_SOURCE_LABELS: Record<string, string> = {
  factory: '厂端',
  mobile: '手机端',
  driver: '司机核实',
};

const PRINT_ATTEMPT_STATUS_LABELS: Record<string, string> = {
  initiated: '打印中',
  unknown: '结果未知',
  printed: '已打印',
  failed: '打印失败',
};

export function formatOutboundWeight(milliTonne: number): string {
  return (milliTonne / 1000).toFixed(3);
}

export function formatFullTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function getWeighingStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    first_qr_ready: '待厂端扫描首磅码',
    first_scanning: '厂端首磅采集处理中',
    first_recorded: '首磅已确认，待回磅',
    second_qr_ready: '待厂端扫描回磅码',
    second_scanning: '厂端回磅采集处理中',
    completed: '厂端已出单',
    terminated: '厂端已终止首磅任务',
    expired: '首磅已超过回磅有效期',
    cancelled: '已取消，请重新扫描称重二维码',
  };
  return labels[status] || status;
}

export function getHistoryStatusMeta(
  status: string,
): Pick<HistoryItemView, 'statusLabel' | 'statusTone'> {
  switch (status) {
    case 'completed':
      return { statusLabel: '已完成', statusTone: 'success' };
    case 'first_recorded':
      return { statusLabel: '待回磅', statusTone: 'warning' };
    case 'first_qr_ready':
      return { statusLabel: '待首磅', statusTone: 'warning' };
    case 'first_scanning':
      return { statusLabel: '首磅处理中', statusTone: 'warning' };
    case 'second_qr_ready':
      return { statusLabel: '回磅待扫码', statusTone: 'warning' };
    case 'second_scanning':
      return { statusLabel: '回磅处理中', statusTone: 'warning' };
    case 'expired':
      return { statusLabel: '已过期', statusTone: 'neutral' };
    case 'cancelled':
      return { statusLabel: '已取消', statusTone: 'neutral' };
    case 'terminated':
      return { statusLabel: '已终止', statusTone: 'neutral' };
    default:
      return { statusLabel: status, statusTone: 'neutral' };
  }
}

export function filterVisibleHistory(records: HistoryWeighing[]): HistoryWeighing[] {
  return records.filter((item) => !HIDDEN_HISTORY_STATUSES.has(item.status));
}

export function toHistoryItemView(item: HistoryWeighing): HistoryItemView {
  const type: 'first' | 'second' = item.type === 'second' ? 'second' : 'first';
  const completed = item.status === 'completed';
  const statusMeta = getHistoryStatusMeta(item.status);
  const base: Omit<HistoryItemView, 'mainText' | 'showNetLabel'> = {
    id: item.id,
    type,
    infoText: type === 'first' && item.status === 'first_recorded' ? '首磅完成，等待回磅' : '',
    firstText: formatOutboundWeight(item.firstWeightMilliTonne),
    secondText: formatOutboundWeight(item.secondWeightMilliTonne),
    printable: type === 'second' && completed,
    dateText: formatFullTime(item.secondAt || item.firstAt),
    ...statusMeta,
  };

  if (type === 'second') {
    return {
      ...base,
      mainText: completed
        ? formatOutboundWeight(item.netMilliTonne)
        : formatOutboundWeight(item.secondWeightMilliTonne),
      showNetLabel: completed,
    };
  }

  return {
    ...base,
    mainText: formatOutboundWeight(item.firstWeightMilliTonne),
    showNetLabel: false,
  };
}

export function getLockedReading(
  current?: OutboundWeighing | null,
): { text: string; hint: string } | null {
  if (!current) return null;
  switch (current.status) {
    case 'first_qr_ready':
      return {
        text: formatOutboundWeight(current.firstWeightMilliTonne),
        hint: '首磅已锁定 · 刷新二维码重称',
      };
    case 'first_scanning':
      return {
        text: formatOutboundWeight(current.firstWeightMilliTonne),
        hint: '首磅已锁定 · 厂端正在采集',
      };
    case 'second_qr_ready':
      return {
        text: formatOutboundWeight(current.secondWeightMilliTonne),
        hint: '回磅已锁定 · 刷新二维码重称',
      };
    case 'second_scanning':
      return {
        text: formatOutboundWeight(current.secondWeightMilliTonne),
        hint: '回磅已锁定 · 厂端正在采集',
      };
    default:
      return null;
  }
}

export function shouldShowAdmission(params: {
  admitted: boolean;
  qr: QrView | null;
  hold: OutboundHold | null;
  current: OutboundWeighing | null;
}): boolean {
  const { admitted, qr, hold, current } = params;
  const qrActive = !!qr;
  const mineResume =
    !!(hold && hold.active && hold.mine && !qrActive && current) &&
    (current.status === 'first_qr_ready' || current.status === 'second_qr_ready');
  const scanning =
    !!current &&
    (current.status === 'first_scanning' || current.status === 'second_scanning');
  const otherHold = !!(hold && hold.active && !hold.mine);
  const completed = !!(current && current.status === 'completed');
  // 首磅已被厂端确认后直接展示首磅结果和“回磅”按钮，
  // 不再切回固定称重二维码要求司机重新扫码。
  const firstRecorded = !!(current && current.status === 'first_recorded');

  return (
    !firstRecorded &&
    !admitted &&
    !qrActive &&
    !mineResume &&
    !scanning &&
    !otherHold &&
    !completed
  );
}

export function getAdmissionStage(current?: OutboundWeighing | null): 'first' | 'second' {
  if (
    current &&
    (current.status === 'first_recorded' ||
      current.status === 'second_qr_ready' ||
      current.status === 'second_scanning')
  ) {
    return 'second';
  }
  return 'first';
}

export function formatHoldCountdown(
  hold: OutboundHold,
  elapsedSeconds: number,
  baseRemaining: number,
  baseClaimElapsed: number,
): { text: string; remaining: number } {
  if (hold.status === 'claimed') {
    const elapsed = baseClaimElapsed + elapsedSeconds;
    return {
      text: `厂端处理中 ${Math.floor(elapsed / 60)} 分 ${elapsed % 60} 秒`,
      remaining: 0,
    };
  }
  const remaining = Math.max(0, baseRemaining - elapsedSeconds);
  const prefix = hold.mine ? '剩余' : '称重台使用中，剩余';
  return {
    text: `${prefix} ${Math.floor(remaining / 60)} 分 ${remaining % 60} 秒`,
    remaining,
  };
}

function dateOnly(date: Date): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return dateOnly(date);
}

export function monthsAgo(months: number): string {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return dateOnly(date);
}

export function todayDateOnly(): string {
  return dateOnly(new Date());
}

export function getHistoryRangeBounds(
  range: HistoryRange,
  customFrom?: string,
  customTo?: string,
): { from: string; to: string } {
  const today = dateOnly(new Date());
  switch (range) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: daysAgo(6), to: today };
    case '30d':
      return { from: daysAgo(29), to: today };
    case 'custom':
      return {
        from: customFrom || monthsAgo(3),
        to: customTo || today,
      };
    case '3m':
    default:
      return { from: monthsAgo(3), to: today };
  }
}

export function toPrintAttemptView(attempt: OutboundPrintAttempt): PrintAttemptView {
  return {
    id: attempt.id,
    sourceLabel: PRINT_SOURCE_LABELS[attempt.source] ?? attempt.source,
    intentLabel: attempt.intent === 'reprint' ? '补打' : '正常打印',
    statusLabel: PRINT_ATTEMPT_STATUS_LABELS[attempt.status] ?? attempt.status,
    statusTone:
      attempt.status === 'printed'
        ? 'success'
        : attempt.status === 'failed'
          ? 'danger'
          : 'warning',
    timeText: formatFullTime(attempt.initiatedAt),
    reason: attempt.reason,
    actorText: attempt.actorName
      ? `${attempt.source === 'mobile' ? '司机' : '操作员'} ${attempt.actorName}`
      : '',
    scanLabel: attempt.scanVerified ? '已扫码' : '',
  };
}

export interface PrintDisplayMeta {
  statusLabel: string;
  statusTone: 'success' | 'warning' | 'danger' | 'neutral';
  actionLabel: string;
  scanTitle: string;
  scanPlaceholder: string;
  scanButton: string;
  isReprint: boolean;
}

export function derivePrintDisplay(status: OutboundPrintStatus): PrintDisplayMeta {
  const isReprint = status.scanRequired && (!!status.lastAttempt || status.retryAsReprint);
  let actionLabel = '打印单据';
  let statusTone: PrintDisplayMeta['statusTone'] = 'neutral';

  if (status.activeCommand) {
    actionLabel = '查看打印进度';
    statusTone = 'warning';
  } else if (status.needsVerify) {
    actionLabel = '核实打印结果';
    statusTone = 'warning';
  } else if (status.printStatus === 'printed') {
    actionLabel = '再次打印';
    statusTone = 'success';
  } else if (status.printStatus === 'failed') {
    actionLabel = '重新打印';
    statusTone = 'danger';
  } else if (status.printStatus === 'unknown') {
    actionLabel = '核实打印结果';
    statusTone = 'warning';
  } else if (status.printStatus === 'printing') {
    actionLabel = '查看打印进度';
    statusTone = 'warning';
  } else if (status.printStatus === 'unprinted') {
    actionLabel = '打印单据';
    statusTone = 'warning';
  }

  const statusLabel = status.activeCommand
    ? '打印中'
    : (PRINT_STATUS_LABELS[status.printStatus] ?? status.printStatus);

  return {
    statusLabel,
    statusTone,
    actionLabel,
    scanTitle: isReprint ? '补打原因' : '打印原因',
    scanPlaceholder: isReprint ? '请填写补打原因' : '请填写打印原因',
    scanButton: isReprint ? '生成补打二维码' : '生成打印二维码',
    isReprint,
  };
}
