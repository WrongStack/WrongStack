import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  announceWebuiReady,
  createWebuiShutdown,
  registerWebuiInstance,
  registerWebuiSignalHandlers,
  type WebUIInstanceRecord,
} from '../../src/webui-server/lifecycle.js';

/**
 * PR 7 of Issue #30 (webui-server 8-PR refactor): lifecycle unit tests.
 *
 * The three lifecycle concerns pulled out of runWebUI — instance
 * registration, the ready/open-browser banner, and SIGINT/SIGTERM
 * teardown — are driven here through their injectable seams, with no
 * disk IO, no browser launch, and no real process signal.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

describe('registerWebuiInstance', () => {
  const captureRegisterCalls = (): {
    calls: Array<{ record: WebUIInstanceRecord; baseDir?: string | undefined }>;
    deps: {
      registerFn: (record: WebUIInstanceRecord, baseDir?: string | undefined) => Promise<void>;
    };
  } => {
    const calls: Array<{ record: WebUIInstanceRecord; baseDir?: string | undefined }> = [];
    return {
      calls,
      deps: {
        registerFn: async (record, baseDir) => {
          calls.push({ record, baseDir });
        },
      },
    };
  };

  it('builds the registry record (basename projectName + url) and passes baseDir', async () => {
    const { calls, deps } = captureRegisterCalls();
    registerWebuiInstance(
      {
        pid: 1234,
        surface: 'webui',
        host: '127.0.0.1',
        httpPort: 3456,
        projectRoot: '/home/me/projects/acme',
        startedAt: '2026-06-13T00:00:00.000Z',
        registryBaseDir: '/cfg',
      },
      deps,
    );
    // fire-and-forget — let the microtask run
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.baseDir).toBe('/cfg');
    expect(calls[0]?.record).toMatchObject({
      pid: 1234,
      httpPort: 3456,
      host: '127.0.0.1',
      projectRoot: '/home/me/projects/acme',
      projectName: 'acme',
      startedAt: '2026-06-13T00:00:00.000Z',
      url: 'http://127.0.0.1:3456',
    });
  });

  it('swallows registry write failures (best-effort)', async () => {
    expect(() =>
      registerWebuiInstance(
        {
          pid: 1,
          surface: 'webui',
          host: '127.0.0.1',
          httpPort: 1,
          projectRoot: '/x',
          startedAt: 't',
          registryBaseDir: undefined,
        },
        { registerFn: async () => Promise.reject(new Error('disk full')) },
      ),
    ).not.toThrow();
    await Promise.resolve();
  });
});

describe('announceWebuiReady', () => {
  function fakeServer() {
    let listener: (() => void) | undefined;
    return {
      on: (_event: 'listening', cb: () => void) => {
        listener = cb;
      },
      fire: () => listener?.(),
    };
  }

  it('logs the banner and opens the browser when open=true', () => {
    const server = fakeServer();
    const logs: string[] = [];
    const opened: string[] = [];
    announceWebuiReady({
      server,
      surface: 'webui',
      host: '127.0.0.1',
      httpPort: 3456,
      open: true,
      log: (m) => logs.push(m),
      openBrowserFn: (u) => opened.push(u),
    });
    // nothing happens until the server is listening
    expect(logs).toHaveLength(0);
    server.fire();
    expect(logs.join('\n')).toContain('WebUI ready');
    expect(opened).toEqual(['http://127.0.0.1:3456']);
  });

  it('does not open the browser when open=false', () => {
    const server = fakeServer();
    const opened: string[] = [];
    announceWebuiReady({
      server,
      surface: 'webui',
      host: '127.0.0.1',
      httpPort: 3456,
      open: false,
      log: () => {},
      openBrowserFn: (u) => opened.push(u),
    });
    server.fire();
    expect(opened).toEqual([]);
  });

  it('keeps the auth token out of logs while passing it to the browser opener', () => {
    const server = fakeServer();
    const logs: string[] = [];
    const opened: string[] = [];
    announceWebuiReady({
      server,
      surface: 'webui',
      host: '127.0.0.1',
      httpPort: 3456,
      open: true,
      wsToken: 'abc123',
      log: (message) => logs.push(message),
      openBrowserFn: (u) => opened.push(u),
    });
    server.fire();
    expect(opened).toEqual(['http://127.0.0.1:3456?token=abc123']);
    expect(logs.join('\n')).toContain('ready at');
    expect(logs.join('\n')).toContain('authentication required');
    expect(logs.join('\n')).toContain('http://127.0.0.1:3456');
    expect(logs.join('\n')).not.toContain('abc123');
    expect(logs.join('\n')).not.toContain('token=');
  });

  it('URL-encodes the auth token', () => {
    const server = fakeServer();
    const opened: string[] = [];
    announceWebuiReady({
      server,
      surface: 'webui',
      host: '127.0.0.1',
      httpPort: 3456,
      open: true,
      wsToken: 'abc+def/ghi=',
      log: () => {},
      openBrowserFn: (u) => opened.push(u),
    });
    server.fire();
    expect(opened).toEqual(['http://127.0.0.1:3456?token=abc%2Bdef%2Fghi%3D']);
  });

  it('distinguishes the wildcard bind from the navigable local URL', () => {
    const server = fakeServer();
    const logs: string[] = [];
    const opened: string[] = [];
    announceWebuiReady({
      server,
      surface: 'webui',
      host: '0.0.0.0',
      httpPort: 8080,
      open: true,
      wsToken: 'abc123',
      log: (message) => logs.push(message),
      openBrowserFn: (u) => opened.push(u),
    });
    server.fire();
    expect(logs.join('\n')).toContain('listening on 0.0.0.0:8080');
    expect(logs.join('\n')).toContain('http://127.0.0.1:8080');
    expect(opened).toEqual(['http://127.0.0.1:8080?token=abc123']);
  });

  it('uses publicUrl for the browser URL when provided', () => {
    const server = fakeServer();
    const opened: string[] = [];
    announceWebuiReady({
      server,
      surface: 'webui',
      host: '127.0.0.1',
      httpPort: 8080,
      publicUrl: 'https://wrongstack.example.com/ui',
      open: true,
      wsToken: 'abc123',
      log: () => {},
      openBrowserFn: (u) => opened.push(u),
    });
    server.fire();
    expect(opened).toEqual(['https://wrongstack.example.com/ui?token=abc123']);
  });
});

describe('createWebuiShutdown', () => {
  function makeRes(overrides: Partial<Parameters<typeof createWebuiShutdown>[0]> = {}) {
    const order: string[] = [];
    let wssCloseCb: (() => void) | undefined;
    let resolveWssClose: (() => void) | undefined;
    const wssCloseStarted = new Promise<void>((resolve) => {
      resolveWssClose = resolve;
    });
    const res: Parameters<typeof createWebuiShutdown>[0] = {
      abortInFlight: () => order.push('abort'),
      unsubscribeEvents: () => order.push('unsub'),
      disposeResources: () => {
        order.push('dispose');
      },
      closeClients: () => order.push('closeClients'),
      closeHttpServer: () => order.push('closeHttp'),
      wss: {
        close: (cb?: () => void) => {
          order.push('wssClose');
          wssCloseCb = cb;
          resolveWssClose?.();
        },
      },
      pid: 99,
      registryBaseDir: '/cfg',
      onStopped: () => order.push('stopped'),
      log: () => {},
      debug: () => {},
      unregisterFn: async (_pid: number, _baseDir?: string) => {
        order.push('unregister');
      },
      ...overrides,
    };
    return {
      res,
      order,
      fireWssClose: () => wssCloseCb?.(),
      waitForWssClose: () => wssCloseStarted,
    };
  }

  it('runs teardown in order and resolves only after unregister settles', async () => {
    const { res, order, fireWssClose, waitForWssClose } = makeRes();
    const shutdown = createWebuiShutdown(res);
    shutdown();
    await waitForWssClose();
    // Teardown awaits resource disposal before closing the HTTP and WS servers.
    expect(order).toEqual([
      'abort',
      'unsub',
      'dispose',
      'closeClients',
      'closeHttp',
      'unregister',
      'wssClose',
    ]);
    // onStopped only after wss close callback + the unregister promise settles
    fireWssClose();
    await new Promise((r) => setTimeout(r, 0));
    expect(order.at(-1)).toBe('stopped');
  });

  it('is idempotent: a second call is a no-op', () => {
    const { res, order } = makeRes();
    const shutdown = createWebuiShutdown(res);
    shutdown();
    const afterFirst = order.length;
    shutdown();
    expect(order.length).toBe(afterFirst);
  });

  it('still resolves when unregister rejects', async () => {
    const { res, fireWssClose, order, waitForWssClose } = makeRes({
      unregisterFn: async () => Promise.reject(new Error('registry gone')),
    });
    const shutdown = createWebuiShutdown(res);
    shutdown();
    await waitForWssClose();
    fireWssClose();
    await new Promise((r) => setTimeout(r, 0));
    expect(order).toContain('stopped');
  });
});

describe('registerWebuiSignalHandlers', () => {
  it('registers on SIGINT/SIGTERM, fires shutdown once, and self-detaches', () => {
    const registered = new Map<string, () => void>();
    const onSpy = vi.spyOn(process, 'on').mockImplementation(((ev: string, cb: () => void) => {
      registered.set(ev, cb);
      return process;
    }) as typeof process.on);
    const offSpy = vi.spyOn(process, 'off').mockImplementation(((ev: string) => {
      registered.delete(ev);
      return process;
    }) as typeof process.off);

    let calls = 0;
    const unregister = registerWebuiSignalHandlers(() => {
      calls++;
    });

    expect(onSpy).toHaveBeenCalledWith('SIGINT', expect.any(Function));
    expect(onSpy).toHaveBeenCalledWith('SIGTERM', expect.any(Function));

    const handler = registered.get('SIGINT');
    expect(handler).toBeDefined();
    handler?.();
    expect(calls).toBe(1);
    // self-detached both listeners
    expect(offSpy).toHaveBeenCalledWith('SIGINT', expect.any(Function));
    expect(offSpy).toHaveBeenCalledWith('SIGTERM', expect.any(Function));

    // returned unregister is safe to call again
    expect(() => unregister()).not.toThrow();
  });
});

describe('runWebuiServerLifecycle', () => {
  it('cancels queued announceListening on immediate shutdown and detaches signal handlers', async () => {
    const { EventEmitter } = await import('node:events');
    const { runWebuiServerLifecycle } = await import('../../src/webui-server-lifecycle.js');

    const sigintBase = process.listenerCount('SIGINT');
    const sigtermBase = process.listenerCount('SIGTERM');

    const wss = new EventEmitter() as InstanceType<typeof EventEmitter> & {
      address: () => { port: number } | null;
      close: (cb: () => void) => void;
    };
    wss.address = () => ({ port: 4100 });
    wss.close = (cb) => cb();

    let activeEventSubscriptions = 0;
    let onListeningCalls = 0;
    let memoryStatsAwaited = false;
    const eventUnsubscribers: Array<() => void> = [];
    const lifecycleState: {
      signalShutdown: (() => void) | undefined;
      embeddedAutoHealDispose: (() => void | Promise<void>) | null;
    } = {
      signalShutdown: undefined,
      embeddedAutoHealDispose: null,
    };

    const { stopped } = runWebuiServerLifecycle({
      host: '127.0.0.1',
      httpPort: 4100,
      setupEvents: () => {
        activeEventSubscriptions += 1;
        eventUnsubscribers.push(() => {
          activeEventSubscriptions -= 1;
        });
      },
      opts: {
        agent: {
          ctx: {
            session: { id: 's1', flush: async () => {} },
            messages: [],
            tokenCounter: { total: () => ({}) },
          },
        },
        session: { id: 's1', flush: async () => {} },
        onListening: () => {
          onListeningCalls += 1;
        },
      } as never,
      wsPort: 4100,
      accessUrl: 'http://127.0.0.1:4100',
      wsToken: 'tok',
      wss: wss as never,
      httpServer: { server: { listening: true, close: () => {} } } as never,
      requireToken: false,
      publicHostnames: [],
      publicWsUrl: undefined,
      clients: new Map(),
      currentSessionId: () => 's1',
      goalHandler: { dispose: () => {} } as never,
      specsHandler: {} as never,
      sddBoardHandler: { dispose: () => {} } as never,
      sddWizardHandler: null,
      worktreeHandler: { dispose: () => {} } as never,
      terminalHandler: { dispose: () => {} } as never,
      rateLimitMax: 60,
      send: () => {},
      sessionPayload: (p) => ({ ...p, sessionId: 's1' }),
      handleMessage: (() => {}) as never,
      pendingConfirms: new Map(),
      buildSessionStartPayload: (() => ({})) as never,
      sessionAgents: { ids: () => ['s1'], closeAll: async () => {} } as never,
      lifecycleState,
      abortControllers: new Map(),
      flushAllStreamBuffers: () => {},
      eventUnsubscribers,
      releaseSessionSalvage: () => {},
      autoWakeHost: undefined,
      stopEmptySessionCleanup: null,
      credentialWatcherClose: undefined,
      kanbanRunMirror: null,
      kanbanSupervisor: null,
      stopKanbanSupervisorMemoryStats: async () => {
        await new Promise<void>((r) => queueMicrotask(r));
        memoryStatsAwaited = true;
      },
      unregisterWebuiClient: () => {},
      ipv6LoopbackServer: null,
      registryBaseDir: '.temp_files/test-f14-registry',
      stopLiveStatusLogger: () => {},
      terminalLogView: { mutedCount: 0, stop: () => {} } as never,
    });

    lifecycleState.signalShutdown?.();
    await stopped;
    await new Promise<void>((r) => queueMicrotask(r));

    expect(activeEventSubscriptions).toBe(0);
    expect(onListeningCalls).toBe(0);
    expect(memoryStatsAwaited).toBe(true);
    expect(process.listenerCount('SIGINT')).toBe(sigintBase);
    expect(process.listenerCount('SIGTERM')).toBe(sigtermBase);
  });
});
