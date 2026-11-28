import { useSyncExternalStore } from 'react';

export interface Toast {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'danger';
  actionLabel?: string;
  onAction?: () => void;
}

let toasts: Toast[] = [];
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToasts(): Toast[] {
  return toasts;
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(subscribeToasts, getToasts, getToasts);
}

export function dismissToast(id: string): void {
  const timer = timers.get(id);
  if (timer) clearTimeout(timer);
  timers.delete(id);
  toasts = toasts.filter((toast) => toast.id !== id);
  notify();
}

export function pushToast(
  message: string,
  options: { tone?: Toast['tone']; actionLabel?: string; onAction?: () => void; duration?: number } = {},
): string {
  const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const toast: Toast = {
    id,
    message,
    tone: options.tone ?? 'info',
    actionLabel: options.actionLabel,
    onAction: options.onAction,
  };
  toasts = [...toasts.slice(-2), toast];
  notify();
  timers.set(
    id,
    setTimeout(() => dismissToast(id), options.duration ?? (options.actionLabel ? 6000 : 3200)),
  );
  return id;
}
