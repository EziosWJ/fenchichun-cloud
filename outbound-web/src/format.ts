import type { Phase, Weighing } from './types';

export function formatWeight(milliTonne: number): string {
  return (milliTonne / 1000).toFixed(3);
}

export function formatTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function formatClock(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatRemaining(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(safe / 60)} 分 ${safe % 60} 秒`;
}

export function phaseFromWeighing(weighing: Weighing): Phase {
  switch (weighing.status) {
    case 'first_qr_ready':
      return 'first_qr';
    case 'first_scanning':
      return 'first_scanning';
    case 'first_recorded':
      return 'first_recorded';
    case 'second_qr_ready':
      return 'second_qr';
    case 'second_scanning':
      return 'second_scanning';
    case 'completed':
      return 'completed';
    default:
      return 'select';
  }
}

export function phaseLabel(phase: Phase): string {
  switch (phase) {
    case 'select':
      return '选车 / 选客户';
    case 'first_qr':
    case 'first_scanning':
      return '首磅';
    case 'first_recorded':
      return '等待回磅';
    case 'second_qr':
    case 'second_scanning':
      return '回磅';
    case 'completed':
      return '完成';
  }
}

export function stepIndex(phase: Phase): number {
  switch (phase) {
    case 'select':
      return 1;
    case 'first_qr':
    case 'first_scanning':
      return 2;
    case 'first_recorded':
    case 'second_qr':
    case 'second_scanning':
      return 3;
    case 'completed':
      return 4;
  }
}

export function printStatusLabel(status?: string): string {
  switch (status) {
    case 'unprinted':
      return '未打印';
    case 'printing':
      return '打印中';
    case 'printed':
      return '已打印';
    case 'failed':
      return '打印失败';
    case 'unknown':
      return '结果未知';
    default:
      return '未查询';
  }
}

export function printAttemptStatusLabel(status: string): string {
  switch (status) {
    case 'initiated':
      return '打印中';
    case 'unknown':
      return '结果未知';
    case 'printed':
      return '已打印';
    case 'failed':
      return '打印失败';
    default:
      return status;
  }
}

export function printSourceLabel(source: string): string {
  switch (source) {
    case 'factory':
      return '厂端';
    case 'mobile':
      return '手机端';
    case 'mobile_history':
      return '手机网页';
    case 'driver':
      return '司机核实';
    default:
      return source;
  }
}

export function isActiveStatus(status: string): boolean {
  return [
    'first_qr_ready',
    'first_scanning',
    'first_recorded',
    'second_qr_ready',
    'second_scanning',
  ].includes(status);
}

export function loadRecentPlates(): string[] {
  try {
    const raw = window.localStorage.getItem('fcc.outbound.web.recent-plates.v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberRecentPlate(plate: string): string[] {
  const normalized = plate.trim().toUpperCase();
  if (!normalized) return loadRecentPlates();
  const next = [normalized, ...loadRecentPlates().filter((item) => item !== normalized)].slice(0, 6);
  try {
    window.localStorage.setItem('fcc.outbound.web.recent-plates.v1', JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
