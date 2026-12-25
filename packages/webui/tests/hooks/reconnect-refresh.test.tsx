/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSING = 2;
  static CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: { type: string; payload?: Record<string, unknown> }[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({ code: 1006, reason: '' });
  }
  receive(type: string, payload: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify({ type, payload }) });
  }
  count(type: string) {
    return this.sent.filter((m) => m.type === type).length;
  }
}
vi.stubGlobal('WebSocket', FakeSocket);
vi.stubGlobal(
  'fetch',
  vi.fn(async () => ({ ok: true, status: 200 })),
);

// The client is one per page, so every test loads the page's modules afresh.
type Page = Awaited<ReturnType<typeof loadPage>>;
async function loadPage() {
  vi.resetModules();
  const { act, renderHook } = await import('@testing-library/react');
  const { useWebSocketBootstrap } = await import('../../src/hooks/useWebSocket');
  const { useConfigStore, useUIStore } = await import('../../src/stores');
  const { useUserInputStore } = await import('../../src/stores/user-input-store');
  return { act, renderHook, useWebSocketBootstrap, useConfigStore, useUIStore, useUserInputStore };
}
let act: Page['act'];
let useConfigStore: Page['useConfigStore'];
let useUIStore: Page['useUIStore'];
let useUserInputStore: Page['useUserInputStore'];
const socket = () => FakeSocket.all[FakeSocket.all.length - 1]!;
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const start = (eventEpoch: string) => ({
  sessionId: 's1',
  provider: 'p',
  model: 'm',
  cwd: '/x',
  eventEpoch,
});
const confirm = { id: 'c1', sessionId: 's1', toolName: 'bash', input: {}, suggestedPattern: 'x' };
const question = { sessionId: 's1', request: { id: 'q1', title: 'Pick', tabs: [] } };

describe('what a WebUI page does when its connection comes back', () => {
  let unmount: () => void;
  beforeEach(async () => {
    const page = await loadPage();
    ({ act, useConfigStore, useUIStore, useUserInputStore } = page);
    const { useWebSocketBootstrap } = page;
    vi.useFakeTimers();
    FakeSocket.all.length = 0;
    useConfigStore.setState({ autoConnect: true, wsUrl: 'ws://127.0.0.1:41000' } as never);
    unmount = page.renderHook(() => useWebSocketBootstrap()).unmount;
    await settle(10);
    act(() => socket().open());
    await settle(10);
    act(() => socket().receive('session.start', start('epoch-a')));
  }, 30_000);
  afterEach(() => {
    unmount();
    vi.useRealTimers();
  });

  const reopen = async (epoch: string) => {
    act(() => socket().drop());
    await settle(5_000);
    act(() => socket().open());
    await settle(10);
    act(() => socket().receive('session.start', start(epoch)));
  };

  it('replaces a socket whose server no longer answers (F3326)', async () => {
    const dead = socket();
    await settle(120_000);
    expect(dead.count('ping')).toBeGreaterThan(0);
    expect(socket()).not.toBe(dead);
  });

  it('keeps an idle socket whose server answers', async () => {
    const live = socket();
    for (let i = 0; i < 12; i += 1) {
      await settle(20_000);
      act(() => live.receive('pong', {}));
    }
    expect(live.count('ping')).toBeGreaterThan(5);
    expect(socket()).toBe(live);
  });

  it('asks for the settings again after a reconnect (F3327)', async () => {
    expect(socket().count('prefs.get')).toBe(1);
    await reopen('epoch-a');
    expect(socket().count('prefs.get')).toBeGreaterThan(0);
  });

  it('drops prompts of a server process that is gone (F3328)', async () => {
    act(() => useUIStore.getState().showConfirm(confirm as never));
    act(() => useUserInputStore.getState().enqueue(question as never));
    await reopen('epoch-b');
    expect(useUIStore.getState().confirmInfo).toBeNull();
    expect(useUserInputStore.getState().queues).toEqual({});
  });

  it('keeps prompts when the same server process comes back', async () => {
    act(() => useUIStore.getState().showConfirm(confirm as never));
    act(() => useUserInputStore.getState().enqueue(question as never));
    await reopen('epoch-a');
    expect(useUIStore.getState().confirmInfo?.id).toBe('c1');
    expect(useUserInputStore.getState().queues['s1']).toHaveLength(1);
  });

  it('still comes back when the server was away for ten minutes (F3330)', async () => {
    for (let waited = 0; waited < 600; waited += 5) {
      if (socket().readyState !== 3) act(() => socket().drop());
      await settle(5_000);
    }
    const before = FakeSocket.all.length;
    for (let waited = 0; waited < 60; waited += 5) await settle(5_000);
    if (FakeSocket.all.length === before && socket().readyState === 3)
      throw new Error('no further attempt was made');
    act(() => socket().open());
    expect(useConfigStore.getState().wsStatus.state).toBe('open');
  });

  it('reconnects at once when the page is looked at again (F3330)', async () => {
    for (let i = 0; i < 4; i += 1) {
      act(() => socket().drop());
      await settle(9_000);
    }
    act(() => socket().drop());
    await settle(100);
    const before = FakeSocket.all.length;
    act(() => void window.dispatchEvent(new Event('online')));
    await settle(10);
    expect(FakeSocket.all.length).toBe(before + 1);
  });
});
