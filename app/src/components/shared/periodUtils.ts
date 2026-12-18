/**
 * 日期快捷选项与统计时段区间纯逻辑工具（无 RN 依赖，可直接 Vitest 单测）
 */

export type DateShortcutKey = 'today' | 'yesterday' | 'monthStart';

export interface DateShortcut {
  key: DateShortcutKey;
  label: string;
  date: string;
  disabled: boolean;
}

export type PeriodPreset = 'today' | 'week' | 'month' | 'custom';

export interface DateRangeValue {
  startDate: string;
  endDate: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 格式化本地日期为 YYYY-MM-DD */
export function formatDateISO(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 解析 YYYY-MM-DD 为本地日期对象，格式不合法时返回 null */
export function parseDateISO(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const parsed = new Date(year, month, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

/** 在指定基准日期上偏移若干天，返回 YYYY-MM-DD */
export function addDaysISO(base: Date, deltaDays: number): string {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays);
  return formatDateISO(next);
}

/** 校验 YYYY-MM-DD 是否满足 [minDate, maxDate] 闭区间约束 */
export function isDateInRange(date: string, minDate?: string, maxDate?: string): boolean {
  if (minDate && date < minDate) return false;
  if (maxDate && date > maxDate) return false;
  return true;
}

/** 生成日历弹窗顶部「今天 / 昨天 / 本月初」快捷选项（尊重 minDate / maxDate） */
export function getDateShortcuts(
  referenceDate: Date = new Date(),
  bounds?: { minDate?: string; maxDate?: string },
): DateShortcut[] {
  const today = formatDateISO(referenceDate);
  const yesterday = addDaysISO(referenceDate, -1);
  const monthStart = formatDateISO(
    new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1),
  );

  const items: { key: DateShortcutKey; label: string; date: string }[] = [
    { key: 'today', label: '今天', date: today },
    { key: 'yesterday', label: '昨天', date: yesterday },
    { key: 'monthStart', label: '本月初', date: monthStart },
  ];

  return items.map((item) => ({
    ...item,
    disabled: !isDateInRange(item.date, bounds?.minDate, bounds?.maxDate),
  }));
}

/** 计算常用时段预设对应的起止日期（本周按周一至今日，本月按月初至今日） */
export function resolvePeriodRange(
  preset: Exclude<PeriodPreset, 'custom'>,
  referenceDate: Date = new Date(),
): DateRangeValue {
  const today = formatDateISO(referenceDate);
  if (preset === 'today') {
    return { startDate: today, endDate: today };
  }
  if (preset === 'week') {
    const weekdayFromMonday = (referenceDate.getDay() + 6) % 7;
    return {
      startDate: addDaysISO(referenceDate, -weekdayFromMonday),
      endDate: today,
    };
  }
  const monthStart = formatDateISO(
    new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1),
  );
  return { startDate: monthStart, endDate: today };
}

/** 规范化自定义起止日期：若起止均存在且开始晚于结束，则自动交换 */
export function normalizeDateRange(startDate: string, endDate: string): DateRangeValue {
  if (startDate && endDate && startDate > endDate) {
    return { startDate: endDate, endDate: startDate };
  }
  return { startDate, endDate };
}
