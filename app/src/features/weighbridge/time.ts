import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const BUSINESS_CUTOVER_HOURS = 3;
const BUSINESS_OFFSET_MS = (8 - BUSINESS_CUTOVER_HOURS) * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function pad3(value: number): string {
  return String(value).padStart(3, '0');
}

function formatUtcDate(shiftedMs: number): string {
  const d = new Date(shiftedMs);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function parseTimestampMs(iso?: string | null): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed || trimmed.startsWith('0001-01-01')) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return ms;
}

/** 将 ISO 时间戳按北京时间（UTC+8）格式化为 YYYY-MM-DD。 */
export function beijingDateOf(iso?: string | null): string {
  const ms = parseTimestampMs(iso);
  if (ms === null) return '';
  return formatUtcDate(ms + BEIJING_OFFSET_MS);
}

/** 将 ISO 时间戳按北京时间（UTC+8）格式化为 HH:mm。 */
export function beijingClockOf(iso?: string | null): string {
  const ms = parseTimestampMs(iso);
  if (ms === null) return '';
  const d = new Date(ms + BEIJING_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** 将 ISO 时间戳按北京时间业务日（凌晨 03:00 之前归前一日）格式化为 YYYY-MM-DD。 */
export function beijingBusinessDateOf(iso?: string | null): string {
  const ms = parseTimestampMs(iso);
  if (ms === null) return '';
  return formatUtcDate(ms + BUSINESS_OFFSET_MS);
}

/** 当前北京时间自然日期 YYYY-MM-DD。 */
export function beijingToday(now: Date = new Date()): string {
  return formatUtcDate(now.getTime() + BEIJING_OFFSET_MS);
}

/** 当前北京时间业务日期 YYYY-MM-DD（00:00-02:59 归前一日）。 */
export function beijingBusinessToday(now: Date = new Date()): string {
  return formatUtcDate(now.getTime() + BUSINESS_OFFSET_MS);
}

/** 北京时间自然月第一天 YYYY-MM-01。 */
export function beijingMonthStart(now: Date = new Date()): string {
  return `${beijingToday(now).slice(0, 8)}01`;
}

/** 北京时间业务月第一天 YYYY-MM-01。 */
export function beijingBusinessMonthStart(now: Date = new Date()): string {
  return `${beijingBusinessToday(now).slice(0, 8)}01`;
}

/** 将吨数字符串或数字无损解析为整数毫吨，避免浮点累计误差。 */
export function parseToMilliTonne(value?: string | number | null): number {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.round(value * 1000) : 0;
  }
  const cleaned = value.trim().replace(/,/g, '');
  if (!cleaned) return 0;
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) {
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? Math.round(parsed * 1000) : 0;
  }
  const sign = match[1] === '-' ? -1 : 1;
  const intPart = Number(match[2]);
  const fracRaw = match[3] ?? '';
  const fracPadded = (fracRaw + '0000').slice(0, 4);
  const milliFrac = Number(fracPadded.slice(0, 3));
  const roundUp = Number(fracPadded[3]) >= 5 ? 1 : 0;
  return sign * (intPart * 1000 + milliFrac + roundUp);
}

function formatGroupedInt(intValue: number): string {
  return String(intValue).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 将整数毫吨格式化为千分位 2 位小数吨数，如 1,234.56。 */
export function formatMilliTonne2(mt: number): string {
  if (!Number.isFinite(mt)) return '0.00';
  const sign = mt < 0 ? '-' : '';
  const absCenti = Math.round(Math.abs(mt) / 10);
  const intPart = Math.floor(absCenti / 100);
  const decPart = absCenti % 100;
  return `${sign}${formatGroupedInt(intPart)}.${pad2(decPart)}`;
}

/** 将整数毫吨格式化为千分位 3 位小数吨数，如 1,234.567。 */
export function formatMilliTonne3(mt: number): string {
  if (!Number.isFinite(mt)) return '0.000';
  const sign = mt < 0 ? '-' : '';
  const absMilli = Math.round(Math.abs(mt));
  const intPart = Math.floor(absMilli / 1000);
  const decPart = absMilli % 1000;
  return `${sign}${formatGroupedInt(intPart)}.${pad3(decPart)}`;
}

export interface BeijingDayKey {
  calendarToday: string;
  businessToday: string;
}

function nextBeijingBoundaryDelayMs(nowMs: number): number {
  const bjMs = nowMs + BEIJING_OFFSET_MS;
  const msIntoDay = ((bjMs % DAY_MS) + DAY_MS) % DAY_MS;
  const cutoverMs = BUSINESS_CUTOVER_HOURS * 60 * 60 * 1000;
  const delay = msIntoDay < cutoverMs ? cutoverMs - msIntoDay : DAY_MS - msIntoDay;
  // 加 50ms 缓冲确保定时器触发时已越过边界
  return Math.max(1000, delay + 50);
}

/** 实时监听北京时间自然日与业务日变化（AppState 回前台 + 00:00/03:00 定时切换）。 */
export function useBeijingDayKey(): BeijingDayKey {
  const [dayKey, setDayKey] = useState<BeijingDayKey>(() => {
    const now = new Date();
    return {
      calendarToday: beijingToday(now),
      businessToday: beijingBusinessToday(now),
    };
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const sync = () => {
      const now = new Date();
      const nextCalendar = beijingToday(now);
      const nextBusiness = beijingBusinessToday(now);
      setDayKey((prev) =>
        prev.calendarToday === nextCalendar && prev.businessToday === nextBusiness
          ? prev
          : { calendarToday: nextCalendar, businessToday: nextBusiness },
      );
    };

    const scheduleNext = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        sync();
        scheduleNext();
      }, nextBeijingBoundaryDelayMs(Date.now()));
    };

    sync();
    scheduleNext();

    const subscription = AppState?.addEventListener?.('change', (state) => {
      if (state === 'active') {
        sync();
        scheduleNext();
      }
    });

    return () => {
      if (timer) clearTimeout(timer);
      subscription?.remove?.();
    };
  }, []);

  return dayKey;
}
