import { describe, expect, it, vi } from 'vitest';
import { useToastStore } from '../src/hq/data/toast-store.js';

describe('useToastStore timer cleanup (F101)', () => {
  it('cancels pending timers on removeToast and clearToasts', () => {
    vi.useFakeTimers();
    try {
      useToastStore.getState().clearToasts();
      useToastStore.getState().addToast('first', 'info', 60_000);
      expect(vi.getTimerCount()).toBe(1);
      const id = useToastStore.getState().toasts[0]?.id;
      expect(id).toBeDefined();
      useToastStore.getState().removeToast(id!);
      expect(vi.getTimerCount()).toBe(0);

      useToastStore.getState().addToast('second', 'info', 60_000);
      expect(vi.getTimerCount()).toBe(1);
      useToastStore.getState().clearToasts();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
