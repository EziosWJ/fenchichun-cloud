import { useEffect, useState } from 'react';

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const BUSINESS_CUTOVER_HOURS = 3;
const BUSINESS_OFFSET_MS = (8 - BUSINESS_CUTOVER_HOURS) * 60 * 60 * 1000;

const beijingDateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

function toTimestamp(value?: Date | number | string | null): number {
  if (value === undefined) return Date.now();
  if (value === null || value === '') return NaN;
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (value instanceof Date) return value.getTime();
  return new Date(value).getTime();
}

function formatShiftedDate(shiftedMs: number): string {
  const shifted = new Date(shiftedMs);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

export function formatBeijingTime(value: string | null | undefined, precision: 'day' | 'minute' | 'second' = 'minute') {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return '—';
  const formatted = beijingDateTime.format(date);
  return formatted.slice(0, { day: 10, minute: 16, second: 19 }[precision]);
}

/** 返回指定时刻（默认当前时间）的北京自然日 YYYY-MM-DD。 */
export function beijingToday(now?: Date | number): string {
  const ms = toTimestamp(now);
  if (!Number.isFinite(ms)) return '';
  return formatShiftedDate(ms + BEIJING_OFFSET_MS);
}

/** 返回指定时刻（默认当前时间）的北京业务日 YYYY-MM-DD（每日 03:00 切日）。 */
export function beijingBusinessToday(now?: Date | number): string {
  const ms = toTimestamp(now);
  if (!Number.isFinite(ms)) return '';
  return formatShiftedDate(ms + BUSINESS_OFFSET_MS);
}

/** 解析 ISO 时间戳为北京自然日 YYYY-MM-DD；正确处理 Z 与任意时区偏移。 */
export function beijingDateOf(iso: string | null | undefined): string {
  const ms = toTimestamp(iso);
  if (!Number.isFinite(ms)) return '';
  return formatShiftedDate(ms + BEIJING_OFFSET_MS);
}

/** 解析 ISO 时间戳为北京时间 HH:mm；正确处理 Z 与任意时区偏移。 */
export function beijingClockOf(iso: string | null | undefined): string {
  const ms = toTimestamp(iso);
  if (!Number.isFinite(ms)) return '';
  const shifted = new Date(ms + BEIJING_OFFSET_MS);
  return `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

/** 解析 ISO 时间戳为北京业务日 YYYY-MM-DD（00:00-02:59 归入前一天）。 */
export function beijingBusinessDateOf(iso: string | null | undefined): string {
  const ms = toTimestamp(iso);
  if (!Number.isFinite(ms)) return '';
  return formatShiftedDate(ms + BUSINESS_OFFSET_MS);
}

/** 返回指定时刻（默认当前时间）所在北京自然月的起止日期。 */
export function beijingMonthRange(now?: Date | number): { from: string; to: string } {
  const today = beijingToday(now);
  if (!today) return { from: '', to: '' };
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${today.slice(0, 8)}01`,
    to: `${today.slice(0, 8)}${pad2(lastDay)}`,
  };
}

/** 返回指定时刻（默认当前时间）所在北京业务月的月初日期 YYYY-MM-01。 */
export function beijingBusinessMonthStart(now?: Date | number): string {
  const businessToday = beijingBusinessToday(now);
  return businessToday ? `${businessToday.slice(0, 8)}01` : '';
}

export interface CurrentBeijingDate {
  calendarToday: string;
  businessToday: string;
}

function readCurrentBeijingDate(): CurrentBeijingDate {
  const now = Date.now();
  return {
    calendarToday: beijingToday(now),
    businessToday: beijingBusinessToday(now),
  };
}

/** 实时追踪北京自然日与业务日；监听标签页可见性、窗口聚焦及每分钟检查。 */
export function useCurrentBeijingDate(): CurrentBeijingDate {
  const [dates, setDates] = useState<CurrentBeijingDate>(readCurrentBeijingDate);

  useEffect(() => {
    const sync = () => {
      const next = readCurrentBeijingDate();
      setDates((prev) =>
        prev.calendarToday === next.calendarToday && prev.businessToday === next.businessToday
          ? prev
          : next,
      );
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') sync();
    };

    const timer = window.setInterval(sync, 60_000);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return dates;
}
