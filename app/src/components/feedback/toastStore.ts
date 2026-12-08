export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  message?: string;
  durationMs: number;
}

export interface ToastOptions {
  tone?: ToastTone;
  title: string;
  message?: string;
  durationMs?: number;
}

type ToastListener = (items: ToastItem[]) => void;

const listeners = new Set<ToastListener>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let queue: ToastItem[] = [];
let seq = 0;

function notify() {
  const snapshot = [...queue];
  listeners.forEach((listener) => listener(snapshot));
}

export function subscribeToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  listener([...queue]);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissToast(id?: string) {
  if (!id) {
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();
    queue = [];
    notify();
    return;
  }

  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
  const next = queue.filter((item) => item.id !== id);
  if (next.length !== queue.length) {
    queue = next;
    notify();
  }
}

export function showToast(options: ToastOptions): string {
  const tone: ToastTone = options.tone ?? 'info';
  const defaultDuration = tone === 'error' ? 3600 : 2600;
  const durationMs = options.durationMs ?? defaultDuration;
  const id = `toast-${++seq}`;

  const item: ToastItem = {
    id,
    tone,
    title: options.title,
    message: options.message,
    durationMs,
  };

  // 最多同时保留 2 条，避免遮挡顶部区域
  const trimmed = queue.slice(-1);
  const removed = queue.slice(0, Math.max(0, queue.length - 1));
  removed.forEach((old) => {
    const t = timers.get(old.id);
    if (t) {
      clearTimeout(t);
      timers.delete(old.id);
    }
  });

  queue = [...trimmed, item];
  notify();

  if (durationMs > 0) {
    const timer = setTimeout(() => {
      dismissToast(id);
    }, durationMs);
    timers.set(id, timer);
  }

  return id;
}

export const toast = {
  show: showToast,
  success: (title: string, message?: string, durationMs?: number) =>
    showToast({ tone: 'success', title, message, durationMs }),
  info: (title: string, message?: string, durationMs?: number) =>
    showToast({ tone: 'info', title, message, durationMs }),
  warning: (title: string, message?: string, durationMs?: number) =>
    showToast({ tone: 'warning', title, message, durationMs }),
  error: (title: string, message?: string, durationMs?: number) =>
    showToast({ tone: 'error', title, message, durationMs }),
  dismiss: dismissToast,
};
