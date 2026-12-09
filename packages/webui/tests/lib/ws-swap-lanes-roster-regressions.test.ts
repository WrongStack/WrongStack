import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeWS {
  url: string;
  readyState: number;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: ((ev: { code: number; reason: string }) => void) | null;
  onerror: ((err: unknown) => void) | null;
  close: (code?: number, reason?: string) => void;
  send: (data: string) => void;
  binaryType: string;
}

const fakeWsState = vi.hoisted(() => {
  const instances: FakeWS[] = [];
  const sent: string[] = [];
  class FakeWebSocket implements FakeWS {
    static OPEN = 1;
    static CONNECTING = 0;
    static CLOSING = 2;
    static CLOSED = 3;
    url: string;
    readyState = 0;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    onclose: ((ev: { code: number; reason: string }) => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;
    binaryType = 'arraybuffer';
    constructor(url: string) {
      this.url = url;
      instances.push(this);
    }
    close(): void {
      this.readyState = 3;
    }
    send(data: string): void {
      sent.push(data);
    }
  }
  return { instances, sent, FakeWebSocket };
});

vi.stubGlobal('WebSocket', fakeWsState.FakeWebSocket);
vi.stubGlobal(
  'fetch',
  vi.fn(() => Promise.resolve({ ok: true, status: 200 } as unknown as Response)),
);

import { sendRosterMessage } from '../../src/lib/roster-ws';
import { getWSClient, WrongStackWebSocketClient } from '../../src/lib/ws-client';
import { chatFor, sessionFor } from '../../src/lib/ws-client-utils';
import {
  chatLane,
  DEFAULT_LANE_ID,
  disposeLane,
  ensureLane,
  hasLane,
  laneIds,
  setActiveLane,
} from '../../src/stores/chat-lanes';
import {
  disposeSessionLane,
  ensureSessionLane,
  hasSessionLane,
  SESSION_DEFAULT_LANE_ID,
  sessionLaneIds,
  setActiveSessionLane,
} from '../../src/stores/session-lanes';
import { useSessionTabStore } from '../../src/stores/session-tab-store';
import type { WSServerMessage } from '../../src/types';

function sentOf(type: string) {
  return fakeWsState.sent
    .map((raw) => JSON.parse(raw) as { type: string; payload?: Record<string, unknown> })
    .filter((m) => m.type === type);
}

async function openLatest(client: WrongStackWebSocketClient): Promise<FakeWS> {
  const conn = client.connect();
  await new Promise((r) => setTimeout(r, 15));
  const ws = fakeWsState.instances[fakeWsState.instances.length - 1];
  if (!ws) throw new Error('expected FakeWebSocket instance');
  ws.readyState = fakeWsState.FakeWebSocket.OPEN;
  ws.onopen?.();
  await conn;
  return ws;
}

function resetLanes() {
  setActiveLane(DEFAULT_LANE_ID);
  setActiveSessionLane(SESSION_DEFAULT_LANE_ID);
  for (const id of [...laneIds()]) disposeLane(id);
  for (const id of [...sessionLaneIds()]) disposeSessionLane(id);
  useSessionTabStore.setState({ openTabIds: [] });
}

function sessionMsg(sessionId: string): WSServerMessage {
  return {
    type: 'session.update',
    sessionId,
    payload: { sessionId },
  } as unknown as WSServerMessage;
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  fakeWsState.instances.length = 0;
  fakeWsState.sent.length = 0;
  resetLanes();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('F69: WrongStackWebSocketClient queued swap flush and swap guard', () => {
  it('flushes a queued session.new on open while still suppressing rapid duplicates', async () => {
    const client = new WrongStackWebSocketClient('ws://127.0.0.1:65535');

    expect(client.send({ type: 'session.new', payload: {} })).toBe(true);
    expect(client.send({ type: 'session.new', payload: {} })).toBe(false);

    await openLatest(client);

    expect(sentOf('session.new')).toHaveLength(1);
    expect(client.send({ type: 'session.new', payload: {} })).toBe(false);
    expect(sentOf('session.new')).toHaveLength(1);

    client.disconnect();
  });

  it('does not arm pendingSwapTarget when queueIfDisconnected is false while disconnected', async () => {
    const client = new WrongStackWebSocketClient('ws://127.0.0.1:65535');

    expect(
      client.send(
        { type: 'session.resume', payload: { id: 'sess-42' } },
        { queueIfDisconnected: false },
      ),
    ).toBe(false);

    expect(client.send({ type: 'session.resume', payload: { id: 'sess-42' } })).toBe(true);
    await openLatest(client);

    const resumes = sentOf('session.resume');
    expect(resumes).toHaveLength(1);
    expect(resumes[0]?.payload?.id).toBe('sess-42');

    client.disconnect();
  });
});

describe('F70: chatFor / sessionFor sentinel exclusion and orphan session-lane reclamation', () => {
  it('excludes __unbound__ sentinel from MAX_LANES and enforces the 4 real-lane ceiling', () => {
    ensureLane(DEFAULT_LANE_ID);
    ensureSessionLane(SESSION_DEFAULT_LANE_ID);
    useSessionTabStore.setState({ openTabIds: ['a1', 'a2', 'a3', 'a4'] });
    for (const id of ['a1', 'a2', 'a3']) {
      ensureLane(id);
      ensureSessionLane(id);
    }

    expect(chatFor(sessionMsg('a4'))).not.toBeNull();
    expect(sessionFor(sessionMsg('a4'))).not.toBeNull();
    expect(chatFor(sessionMsg('a5'))).toBeNull();
    expect(sessionFor(sessionMsg('a5'))).toBeNull();
  });

  it('reclaims orphan session-only lanes while preserving streaming orphans', () => {
    useSessionTabStore.setState({ openTabIds: ['b1', 'b2', 'b3', 'b4'] });
    ensureSessionLane('orphan-session-only');
    for (const id of ['b1', 'b2', 'b3']) ensureSessionLane(id);

    expect(sessionFor(sessionMsg('b4'))).not.toBeNull();
    expect(hasSessionLane('orphan-session-only')).toBe(false);
    expect(hasSessionLane('b4')).toBe(true);

    resetLanes();
    useSessionTabStore.setState({ openTabIds: ['c1', 'c2', 'c3', 'c4'] });
    ensureLane('streaming-orphan');
    chatLane('streaming-orphan').setLoading(true);
    ensureSessionLane('streaming-orphan');
    for (const id of ['c1', 'c2', 'c3']) {
      ensureLane(id);
      ensureSessionLane(id);
    }

    expect(sessionFor(sessionMsg('c4'))).toBeNull();
    expect(hasLane('streaming-orphan')).toBe(true);
    expect(hasSessionLane('streaming-orphan')).toBe(true);
  });
});

describe('F71: sendRosterMessage inflight ownership', () => {
  it('does not delete a newer call inflight entry when an earlier connect() rejects', async () => {
    const client = getWSClient();
    const listeners = new Map<string, Set<(msg: unknown) => void>>();
    const d1 = deferred<void>();
    let connectCall = 0;

    vi.spyOn(client, 'connect').mockImplementation(() => {
      connectCall += 1;
      return connectCall === 1 ? d1.promise : Promise.resolve();
    });
    vi.spyOn(client, 'on').mockImplementation(((type: string, fn: (msg: unknown) => void) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
      return () => {
        set?.delete(fn);
      };
    }) as typeof client.on);
    vi.spyOn(client, 'send').mockReturnValue(true);

    const p1 = sendRosterMessage('agent-roster.list', {}).catch((e: Error) => e.message);
    const p2 = sendRosterMessage('agent-roster.list', {}).catch((e: Error) => e.message);
    await Promise.resolve();
    await Promise.resolve();

    d1.reject(new Error('c1-fail'));
    expect(await p1).toBe('c1-fail');

    const p3 = sendRosterMessage('agent-roster.list', {});
    await Promise.resolve();
    await Promise.resolve();

    expect(listeners.get('agent-roster.list')?.size).toBe(1);
    for (const fn of [...(listeners.get('agent-roster.list') ?? [])]) {
      fn({ payload: { items: ['v3'] } });
    }

    expect(await p2).toContain('superseded');
    expect(await p3).toEqual({ items: ['v3'] });
  });
});
