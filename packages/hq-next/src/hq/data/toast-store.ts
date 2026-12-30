/**
 * Toast notification store — lightweight queue for transient error/success
 * messages in the HQ dashboard. Uses zustand, matching the same pattern as
 * store.ts so the existing state infrastructure is reused without adding a
 * new dependency.
 */

import { create } from 'zustand';

export type ToastSeverity = 'error' | 'warning' | 'info' | 'success';

export interface ToastEntry {
  id: string;
  message: string;
  severity: ToastSeverity;
  createdAt: number;
  /** Auto-dismiss timeout in ms. 0 = sticky (must close manually). */
  ttlMs: number;
  /** Optional action label shown on a dismiss button. */
  action?: string | undefined;
}

interface ToastState {
  toasts: ToastEntry[];
  addToast: (message: string, severity?: ToastSeverity, ttlMs?: number, action?: string) => void;
  removeToast: (id: string) => void;
  clearToasts: () => void;
}

const MAX_TOASTS = 5;
const DEFAULT_TTL_MS = 6_000;

let counter = 0;
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearToastTimer(id: string): void {
  const handle = toastTimers.get(id);
  if (handle !== undefined) {
    clearTimeout(handle);
    toastTimers.delete(id);
  }
}

export const useToastStore = create<ToastState>()((set) => ({
  toasts: [],
  addToast: (message, severity = 'info', ttlMs = DEFAULT_TTL_MS, action) => {
    const effectiveTtlMs =
      ttlMs === 0
        ? 0
        : typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs >= 1
          ? Math.min(Math.floor(ttlMs), 2_147_483_647)
          : DEFAULT_TTL_MS;
    const id = `toast-${++counter}-${Date.now()}`;
    const entry: ToastEntry = {
      id,
      message,
      severity,
      createdAt: Date.now(),
      ttlMs: effectiveTtlMs,
      action,
    };
    set((state) => {
      const dropCount = Math.max(0, state.toasts.length - (MAX_TOASTS - 1));
      for (let i = 0; i < dropCount; i++) {
        const dropped = state.toasts[i];
        if (dropped) clearToastTimer(dropped.id);
      }
      return {
        toasts: [...state.toasts.slice(-(MAX_TOASTS - 1)), entry],
      };
    });
    if (effectiveTtlMs > 0) {
      const handle = setTimeout(() => {
        toastTimers.delete(id);
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, effectiveTtlMs);
      toastTimers.set(id, handle);
    }
  },
  removeToast: (id) => {
    clearToastTimer(id);
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
  clearToasts: () => {
    for (const handle of toastTimers.values()) clearTimeout(handle);
    toastTimers.clear();
    set({ toasts: [] });
  },
}));
