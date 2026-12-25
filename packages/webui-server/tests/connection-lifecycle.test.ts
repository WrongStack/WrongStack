import { EventBus } from '@wrongstack/contracts/kernel';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import {
  type ClientWithConnectionInfo,
  createConnectionLifecycle,
} from '../src/server/connection-lifecycle.js';
import { registerSetupEventsToolHandlers } from '../src/server/setup-events-tool-handlers.js';

class TestSocket {
  readonly listeners = new Map<string, (...args: unknown[]) => unknown>();
  readonly close = vi.fn();
  on(event: string, listener: (...args: never[]) => unknown): this {
    this.listeners.set(event, listener as (...args: unknown[]) => unknown);
    return this;
  }
  removeListener(event: string, listener: (...args: never[]) => unknown): this {
    if (this.listeners.get(event) === listener) this.listeners.delete(event);
    return this;
  }
  async emit(event: string, value?: unknown): Promise<void> {
    await this.listeners.get(event)?.(value);
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createConnectionLifecycle', () => {
  it('installs socket error protection before authentication and does not register a denial', async () => {
    const socket = new TestSocket();
    const clients = new Map<WebSocket, { id: string }>();
    const registerClient = vi.fn();
    const lifecycle = createConnectionLifecycle({
      clients,
      pendingConfirms: new Map(),
      authenticate: (ws) => {
        expect(ws).toBe(socket);
        expect(socket.listeners.has('error')).toBe(true);
        return false;
      },
      createClient: (_ws, id) => ({ id }),
      registerClient,
      decode: () => ({ ok: false, issue: { code: 'bad', message: 'bad' } }),
      dispatch: vi.fn(),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: vi.fn(async () => ({})),
    });

    await lifecycle(socket as never, undefined);
    expect(registerClient).not.toHaveBeenCalled();
    expect(clients.size).toBe(0);
  });

  it('fails closed and detaches socket protection when authentication throws', async () => {
    const socket = new TestSocket();
    const clients = new Map<WebSocket, { id: string }>();
    const log = vi.fn();
    const lifecycle = createConnectionLifecycle({
      clients,
      pendingConfirms: new Map(),
      authenticate: async () => {
        throw new Error('auth backend failed');
      },
      createClient: (_ws, id) => ({ id }),
      registerClient: vi.fn(),
      decode: () => ({ ok: false, issue: { code: 'bad', message: 'bad' } }),
      dispatch: vi.fn(),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: vi.fn(async () => ({})),
      log,
    });

    await expect(lifecycle(socket as never, undefined)).resolves.toBeUndefined();
    expect(socket.close).toHaveBeenCalledWith(1011, 'Authentication failed');
    expect(socket.listeners.has('error')).toBe(false);
    expect(clients.size).toBe(0);
    expect(log).toHaveBeenCalledWith(
      'error',
      'webui_server.authentication_failed',
      expect.objectContaining({ message: 'auth backend failed' }),
    );
  });

  it('rolls back partial client ownership when registration throws', async () => {
    const socket = new TestSocket();
    const clients = new Map<WebSocket, { id: string }>();
    const unregisterClient = vi.fn();
    const log = vi.fn();
    const lifecycle = createConnectionLifecycle({
      clients,
      pendingConfirms: new Map(),
      createClient: (_ws, id) => ({ id }),
      registerClient: () => {
        throw new Error('sub-handler registration failed');
      },
      unregisterClient,
      decode: () => ({ ok: true, message: { type: 'ping' } }),
      dispatch: vi.fn(),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: vi.fn(async () => ({})),
      log,
    });

    await expect(lifecycle(socket as never, undefined)).resolves.toBeUndefined();
    expect(clients.size).toBe(0);
    expect(unregisterClient).toHaveBeenCalledWith(socket);
    expect(socket.listeners.has('error')).toBe(false);
    expect(socket.close).toHaveBeenCalledWith(1011, 'Client registration failed');
    expect(log).toHaveBeenCalledWith(
      'error',
      'webui_server.client_registration_failed',
      expect.objectContaining({ message: 'sub-handler registration failed' }),
    );
  });

  it('replays pending confirms, sends session.start, and dispatches decoded messages', async () => {
    const socket = new TestSocket();
    const send = vi.fn();
    const dispatch = vi.fn(async () => undefined);
    const lifecycle = createConnectionLifecycle({
      clients: new Map<WebSocket, { id: string }>(),
      pendingConfirms: new Map([['confirm-1', { resolve: vi.fn(), payload: { id: 'confirm-1' } }]]),
      createClient: (_ws, id) => ({ id }),
      registerClient: vi.fn(),
      decode: () => ({ ok: true, message: { type: 'ping' } }),
      dispatch,
      send,
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({ sessionId: 'session-1' }),
      isRunActive: (sessionId) => sessionId === 'session-1',
    });

    await lifecycle(socket as never, undefined);
    await socket.emit('message', Buffer.from('{"type":"ping"}'));
    expect(send).toHaveBeenCalledWith(socket, {
      type: 'tool.confirm_needed',
      payload: { id: 'confirm-1' },
    });
    // `eventEpoch` names this process's frame numbering for reconnect catch-up.
    expect(send).toHaveBeenCalledWith(socket, {
      type: 'session.start',
      payload: {
        sessionId: 'session-1',
        // Without it a page takes the session for idle and starts its next prompt.
        isRunning: true,
        eventEpoch: expect.stringMatching(/^[0-9a-f]{16}$/),
      },
    });
    // VibeUI clears its confirmations on the session.start of another session.
    expect(send.mock.calls.map(([, message]) => message.type)).toEqual([
      'session.start',
      'tool.confirm_needed',
    ]);
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('shows an open question again to a page that connects later', async () => {
    // The page keeps the form in memory only, so a reload lost it and the run
    // went on waiting for an answer nobody could give.
    const events = new EventBus();
    const pendingConfirms = new Map();
    registerSetupEventsToolHandlers({
      on: (event, listener) => {
        events.on(event, listener);
      },
      broadcast: vi.fn(),
      clients: new Map(),
      context: { projectRoot: '.' } as never,
      pendingConfirms,
      sessionPayload: (payload) => payload,
      appendForCurrentSession: vi.fn(),
    });
    const connect = async () => {
      const send = vi.fn();
      const socket = new TestSocket();
      await createConnectionLifecycle({
        clients: new Map<WebSocket, { id: string }>(),
        pendingConfirms,
        createClient: (_ws, id) => ({ id }),
        registerClient: vi.fn(),
        decode: () => ({ ok: true, message: {} }),
        dispatch: vi.fn(async () => undefined),
        send,
        sessionPayload: (payload) => payload,
        buildInitialPayload: async () => ({}),
      })(socket as never, undefined);
      return send.mock.calls.map(([, message]) => message);
    };
    const request = { id: 'q1', tabs: [] } as never;
    events.emit('user.input_requested', { sessionId: 's1', request, resolve: vi.fn() });

    const messages = await connect();
    expect(messages).toContainEqual({
      type: 'user.input_requested',
      payload: { sessionId: 's1', request },
    });
    // VibeUI starts with an empty list of questions on session.start.
    expect(messages.map((message) => message.type)).toEqual([
      'session.start',
      'user.input_requested',
    ]);

    events.emit('user.input_resolved', {
      sessionId: 's1',
      requestId: 'q1',
      response: { requestId: 'q1', status: 'submitted', answers: [] },
      source: 'user',
    });
    expect((await connect()).map((message) => message.type)).not.toContain('user.input_requested');
  });

  it('drains pending confirmations after the final client disconnects', async () => {
    vi.useFakeTimers();
    const socket = new TestSocket();
    const resolve = vi.fn();
    const lifecycle = createConnectionLifecycle({
      clients: new Map<WebSocket, { id: string }>(),
      pendingConfirms: new Map([['confirm-1', { resolve }]]),
      createClient: (_ws, id) => ({ id }),
      registerClient: vi.fn(),
      decode: () => ({ ok: true, message: {} }),
      dispatch: vi.fn(async () => undefined),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
      confirmDrainGraceMs: 10,
    });

    await lifecycle(socket as never, undefined);
    await socket.emit('close');
    await vi.advanceTimersByTimeAsync(10);
    expect(resolve).toHaveBeenCalledWith('no');
  });

  it('does not leak a client or send initial frames when the socket closes during async authenticate or buildInitialPayload (F613)', async () => {
    let releaseAuth!: (ok: boolean) => void;
    let notifyAuthEntered!: () => void;
    const authEntered = new Promise<void>((r) => {
      notifyAuthEntered = r;
    });
    const clients = new Map<WebSocket, { id: string }>();
    const registerClient = vi.fn();
    const send = vi.fn();

    const lifecycle = createConnectionLifecycle({
      clients,
      pendingConfirms: new Map([['confirm-1', { resolve: vi.fn(), payload: { id: 'confirm-1' } }]]),
      authenticate: async () => {
        notifyAuthEntered();
        return new Promise<boolean>((r) => {
          releaseAuth = r;
        });
      },
      createClient: (_ws, id) => ({ id }),
      registerClient,
      decode: () => ({ ok: true, message: {} }),
      dispatch: vi.fn(async () => undefined),
      send,
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
    });

    const socket = new TestSocket();
    const run = lifecycle(socket as never, undefined);
    await authEntered;
    await socket.emit('close');
    releaseAuth(true);
    await run;

    expect(clients.size).toBe(0);
    expect(registerClient).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(socket.listeners.has('error')).toBe(false);
  });
});

describe('createConnectionLifecycle verbose rejection logging', () => {
  it('falls back to the standard log shape when verboseWsLogging is false', async () => {
    const socket = new TestSocket();
    const log = vi.fn();
    const lifecycle = createConnectionLifecycle<
      ClientWithConnectionInfo,
      undefined,
      { type: string }
    >({
      clients: new Map<WebSocket, ClientWithConnectionInfo>(),
      pendingConfirms: new Map(),
      verboseWsLogging: false,
      log,
      createClient: (_ws, connId) => ({ connId, sessionId: 's1' }),
      registerClient: vi.fn(),
      decode: () => ({
        ok: false,
        issue: { code: 'unknown_type', message: 'Unknown client message: bogus' },
      }),
      dispatch: vi.fn(async () => undefined),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
    });

    await lifecycle(socket as never, undefined);
    await socket.emit('message', Buffer.from('{}'));
    // `unknown_type` is a benign client-drift signal (stale bundle, deprecated
    // type, extra payload) — see the severity policy comment in
    // `connection-lifecycle.ts`. The hook delivers `warn`, not `error`.
    expect(log).toHaveBeenCalledWith(
      'warn',
      'webui_server.message_rejected',
      'Unknown client message: bogus',
    );
  });

  it('emits enriched JSON with per-connection identity when verboseWsLogging is true', async () => {
    const socket = new TestSocket();
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lifecycle = createConnectionLifecycle<
      ClientWithConnectionInfo,
      undefined,
      { type: string }
    >({
      clients: new Map<WebSocket, ClientWithConnectionInfo>(),
      pendingConfirms: new Map(),
      verboseWsLogging: true,
      clientContext: {
        agentId: 'leader',
        projectRoot: '/tmp/proj',
      },
      // `remoteAddress` is per-connection identity, so it rides on the client
      // object (read by `logRejection`) rather than on `clientContext` — see
      // the `clientContext` doc comment in connection-lifecycle.ts.
      createClient: (_ws, connId) => ({
        connId,
        sessionId: 'sess-42',
        remoteAddress: '127.0.0.1',
      }),
      registerClient: vi.fn(),
      decode: () => ({
        ok: false,
        issue: { code: 'unknown_type', message: 'Unknown client message: bogus' },
      }),
      dispatch: vi.fn(async () => undefined),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
    });

    await lifecycle(socket as never, undefined);
    await socket.emit('message', Buffer.from('{}'));

    expect(consoleSpy).toHaveBeenCalledTimes(1);
    const line = consoleSpy.mock.calls[0]?.[0];
    expect(typeof line).toBe('string');
    const parsed = JSON.parse(String(line));
    // `unknown_type` is a benign client-drift signal — see severity policy in
    // `connection-lifecycle.ts`. The verbose payload carries `level: 'warn'`
    // so log consumers can filter on `level` rather than `code` if they
    // prefer.
    expect(parsed).toMatchObject({
      level: 'warn',
      event: 'webui_server.message_rejected',
      message: 'Unknown client message: bogus',
      connectionId: 'c1',
      sessionId: 'sess-42',
      agentId: 'leader',
      projectRoot: '/tmp/proj',
      remoteAddress: '127.0.0.1',
      code: 'unknown_type',
      type: 'bogus',
    });
    expect(parsed).toHaveProperty('timestamp');
  });

  it('extracts the rejected message type from the issue message when code is unknown_type', async () => {
    const socket = new TestSocket();
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lifecycle = createConnectionLifecycle<
      ClientWithConnectionInfo,
      undefined,
      { type: string }
    >({
      clients: new Map<WebSocket, ClientWithConnectionInfo>(),
      pendingConfirms: new Map(),
      verboseWsLogging: true,
      createClient: (_ws, connId) => ({ connId, sessionId: 's1' }),
      registerClient: vi.fn(),
      decode: () => ({
        ok: false,
        issue: { code: 'unknown_type', message: 'Unknown server message: action.run' },
      }),
      dispatch: vi.fn(async () => undefined),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
    });

    await lifecycle(socket as never, undefined);
    await socket.emit('message', Buffer.from('{}'));

    const line = consoleSpy.mock.calls[0]?.[0];
    expect(typeof line).toBe('string');
    const parsed = JSON.parse(String(line));
    expect(parsed['type']).toBe('action.run');
    // unknown_type is warn, not error — see severity policy.
    expect(parsed['level']).toBe('warn');
  });

  it('propagates the clientContext fields onto the verbose log payload', async () => {
    const socket = new TestSocket();
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lifecycle = createConnectionLifecycle<
      ClientWithConnectionInfo,
      undefined,
      { type: string }
    >({
      clients: new Map<WebSocket, ClientWithConnectionInfo>(),
      pendingConfirms: new Map(),
      verboseWsLogging: true,
      clientContext: { agentId: 'executor' },
      createClient: (_ws, connId) => ({ connId, sessionId: 's1' }),
      registerClient: vi.fn(),
      decode: () => ({
        ok: false,
        issue: { code: 'invalid_envelope', message: 'Protocol frame is not valid JSON' },
      }),
      dispatch: vi.fn(async () => undefined),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
    });

    await lifecycle(socket as never, undefined);
    await socket.emit('message', Buffer.from('not-json'));

    const line = consoleSpy.mock.calls[0]?.[0];
    const parsed = JSON.parse(String(line));
    // `invalid_envelope` is the canonical decoder code for "frame did not
    // parse" — benign client wire fault, severity warn (see severity policy
    // in `connection-lifecycle.ts`).
    expect(parsed).toMatchObject({
      level: 'warn',
      event: 'webui_server.message_parse_failed',
      agentId: 'executor',
      code: 'invalid_envelope',
    });
    // projectRoot/remoteAddress omitted — not provided in clientContext
    expect(parsed).not.toHaveProperty('projectRoot');
    expect(parsed).not.toHaveProperty('remoteAddress');
    // No unknown_type → no `type` field
    expect(parsed).not.toHaveProperty('type');
  });

  it('omits per-connection identity when client lacks connId/sessionId', async () => {
    const socket = new TestSocket();
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lifecycle = createConnectionLifecycle<
      ClientWithConnectionInfo,
      undefined,
      { type: string }
    >({
      clients: new Map<WebSocket, ClientWithConnectionInfo>(),
      pendingConfirms: new Map(),
      verboseWsLogging: true,
      createClient: () => ({}),
      registerClient: vi.fn(),
      decode: () => ({
        ok: false,
        issue: { code: 'unknown_type', message: 'Unknown client message: foo' },
      }),
      dispatch: vi.fn(async () => undefined),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
    });

    await lifecycle(socket as never, undefined);
    await socket.emit('message', Buffer.from('{}'));

    const line = consoleSpy.mock.calls[0]?.[0];
    const parsed = JSON.parse(String(line));
    expect(parsed).not.toHaveProperty('connectionId');
    expect(parsed).not.toHaveProperty('sessionId');
    expect(parsed['type']).toBe('foo');
    expect(parsed['level']).toBe('warn');
  });

  it('routes the enriched verbose payload through options.log when both are set', async () => {
    const socket = new TestSocket();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log = vi.fn();
    const lifecycle = createConnectionLifecycle<
      ClientWithConnectionInfo,
      undefined,
      { type: string }
    >({
      clients: new Map<WebSocket, ClientWithConnectionInfo>(),
      pendingConfirms: new Map(),
      verboseWsLogging: true,
      clientContext: { agentId: 'leader' },
      log,
      createClient: (_ws, connId) => ({ connId, sessionId: 'sess-77' }),
      registerClient: vi.fn(),
      // `unsafe_key` → error per severity policy (decoder prototype-pollution
      // tripwire). Using an error-level issue here keeps the assertion
      // meaningful: it distinguishes verbose mode's `error` upgrade path
      // from the warn-only path that `unknown_type` / `invalid_envelope`
      // take.
      decode: () => ({
        ok: false,
        issue: { code: 'unsafe_key', message: 'Tripwire fired: __proto__' },
      }),
      dispatch: vi.fn(async () => undefined),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
    });

    await lifecycle(socket as never, undefined);
    await socket.emit('message', Buffer.from('{}'));

    // The consumer-supplied logger must receive the enriched structured
    // payload — this is the whole point of verbose mode — and must NOT
    // silently fall through to console.*.
    expect(log).toHaveBeenCalledWith(
      'error',
      'webui_server.message_rejected',
      expect.objectContaining({
        level: 'error',
        event: 'webui_server.message_rejected',
        message: 'Tripwire fired: __proto__',
        connectionId: 'c1',
        sessionId: 'sess-77',
        agentId: 'leader',
        code: 'unsafe_key',
      }),
    );
    expect(log).toHaveBeenCalledTimes(1);
    expect(consoleSpy).not.toHaveBeenCalled();
  });

  it('fires onSecurityRejection for unsafe_key but not for unknown_type', async () => {
    const socket = new TestSocket();
    const onSecurityRejection = vi.fn();
    const lifecycle = createConnectionLifecycle<
      ClientWithConnectionInfo,
      undefined,
      { type: string }
    >({
      clients: new Map<WebSocket, ClientWithConnectionInfo>(),
      pendingConfirms: new Map(),
      verboseWsLogging: true,
      clientContext: { agentId: 'leader', projectRoot: '/p' },
      onSecurityRejection,
      createClient: (_ws, connId) => ({ connId, sessionId: 'sess-1' }),
      registerClient: vi.fn(),
      decode: () => ({
        ok: false,
        issue: { code: 'unsafe_key', message: 'Unsafe protocol key: __proto__' },
      }),
      dispatch: vi.fn(async () => undefined),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
    });
    const log = vi.fn();
    const lifecycle2 = createConnectionLifecycle<
      ClientWithConnectionInfo,
      undefined,
      { type: string }
    >({
      clients: new Map<WebSocket, ClientWithConnectionInfo>(),
      pendingConfirms: new Map(),
      verboseWsLogging: true,
      log,
      onSecurityRejection,
      createClient: (_ws, connId) => ({ connId, sessionId: 'sess-2' }),
      registerClient: vi.fn(),
      decode: () => ({
        ok: false,
        issue: { code: 'unknown_type', message: 'Unknown client message: bogus' },
      }),
      dispatch: vi.fn(async () => undefined),
      send: vi.fn(),
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
    });

    // First connection: unsafe_key rejection → callback fires with details
    await lifecycle(socket as never, undefined);
    await socket.emit('message', Buffer.from('{}'));
    expect(onSecurityRejection).toHaveBeenCalledTimes(1);
    expect(onSecurityRejection).toHaveBeenCalledWith({
      issueCode: 'unsafe_key',
      issueMessage: 'Unsafe protocol key: __proto__',
      eventName: 'webui_server.message_rejected',
      connectionId: 'c1',
      sessionId: 'sess-1',
      agentId: 'leader',
      projectRoot: '/p',
    });

    // Second connection: unknown_type rejection → callback does NOT fire
    await lifecycle2(socket as never, undefined);
    await socket.emit('message', Buffer.from('{}'));
    expect(onSecurityRejection).toHaveBeenCalledTimes(1); // unchanged
  });

  it('contains a throwing security-rejection callback and still sends the parse error', async () => {
    const socket = new TestSocket();
    const send = vi.fn();
    const log = vi.fn();
    const lifecycle = createConnectionLifecycle({
      clients: new Map<WebSocket, { id: string }>(),
      pendingConfirms: new Map(),
      onSecurityRejection: () => {
        throw new Error('security sink failed');
      },
      createClient: (_ws, id) => ({ id }),
      registerClient: vi.fn(),
      decode: () => ({
        ok: false,
        issue: { code: 'unsafe_key', message: 'Unsafe protocol key: __proto__' },
      }),
      dispatch: vi.fn(async () => undefined),
      send,
      sessionPayload: (payload) => payload,
      buildInitialPayload: async () => ({}),
      log,
    });

    await lifecycle(socket as never, undefined);
    await expect(socket.emit('message', Buffer.from('{}'))).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      'warn',
      'webui_server.security_rejection_callback_failed',
      expect.objectContaining({ message: 'security sink failed' }),
    );
    expect(send).toHaveBeenCalledWith(
      socket,
      expect.objectContaining({
        type: 'error',
        payload: expect.objectContaining({ phase: 'parse' }),
      }),
    );
  });

  // Severity policy: only `unsafe_key` and `too_deep` trip the error
  // channel — both are the decoder's prototype-pollution and DoS tripwires.
  // Coverage here is intentionally positive (asserts `error`, not warn) so a
  // future refactor cannot silently downgrade these to warn without breaking
  // a test.
  it.each(['unsafe_key', 'too_deep'] as const)(
    'keeps decoder-tripwire code %s at level error regardless of verbose mode',
    async (code) => {
      const socket = new TestSocket();
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const lifecycle = createConnectionLifecycle<
        ClientWithConnectionInfo,
        undefined,
        { type: string }
      >({
        clients: new Map<WebSocket, ClientWithConnectionInfo>(),
        pendingConfirms: new Map(),
        verboseWsLogging: true,
        createClient: (_ws, connId) => ({ connId, sessionId: 's1' }),
        registerClient: vi.fn(),
        decode: () => ({
          ok: false,
          issue: { code, message: `Tripwire fired: ${code}` },
        }),
        dispatch: vi.fn(async () => undefined),
        send: vi.fn(),
        sessionPayload: (payload) => payload,
        buildInitialPayload: async () => ({}),
      });

      await lifecycle(socket as never, undefined);
      await socket.emit('message', Buffer.from('{}'));

      expect(consoleSpy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(String(consoleSpy.mock.calls[0]?.[0]));
      expect(parsed.level).toBe('error');
      expect(parsed.code).toBe(code);
    },
  );
});
