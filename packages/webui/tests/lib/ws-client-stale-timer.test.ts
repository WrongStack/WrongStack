import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindSocketLifecycle } from '../../src/lib/ws-client-connection';

interface FakeSocket {
  onopen: (() => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onerror: ((err: unknown) => void) | null;
  onclose: ((ev: { code: number; reason: string }) => void) | null;
  close: () => void;
}

function fakeSocket(): FakeSocket {
  return {
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    close: () => {},
  };
}

function callbacks() {
  return {
    isCurrentGeneration: () => true,
    onOpen: vi.fn(),
    onMessage: vi.fn(),
    onError: vi.fn(),
    onClose: vi.fn(),
    onTimeout: vi.fn(),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('bindSocketLifecycle timeout ownership', () => {
  it('clears the connect timeout when a current socket opens', () => {
    vi.useFakeTimers();
    expect(vi.getTimerCount()).toBe(0);
    const ws = fakeSocket();
    const cb = callbacks();
    bindSocketLifecycle(ws as never, cb, 30_000);
    expect(vi.getTimerCount()).toBe(1);

    ws.onopen?.();
    expect(cb.onOpen).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(30_000);
    expect(cb.onTimeout).not.toHaveBeenCalled();
    // Only the heartbeat of the open socket is left, and it ends with it.
    expect(vi.getTimerCount()).toBe(1);
    ws.onclose?.({ code: 1006, reason: '' } as never);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the connect timeout when a stale socket opens', () => {
    vi.useFakeTimers();
    expect(vi.getTimerCount()).toBe(0);
    const ws = fakeSocket();
    let current = true;
    const cb = callbacks();
    cb.isCurrentGeneration = () => current;
    bindSocketLifecycle(ws as never, cb, 30_000);
    expect(vi.getTimerCount()).toBe(1);

    current = false;
    ws.onopen?.();

    expect(cb.onOpen).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
