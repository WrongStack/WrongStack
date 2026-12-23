import { describe, expect, it, type Mock, vi } from 'vitest';
import {
  createDurableTeardown,
  type DurableTeardownOptions,
  type TeardownSession,
} from '../src/run-tui-teardown.js';

interface MockSession extends TeardownSession {
  close: Mock<() => Promise<void>>;
  flush: Mock<() => Promise<void>>;
  flushSync: Mock<() => void>;
}

function makeSession(overrides: Partial<MockSession> = {}): MockSession {
  return {
    close: vi.fn().mockResolvedValue(undefined) as unknown as Mock<() => Promise<void>>,
    flush: vi.fn().mockResolvedValue(undefined) as unknown as Mock<() => Promise<void>>,
    flushSync: vi.fn() as unknown as Mock<() => void>,
    ...overrides,
  } as MockSession;
}

function makeOpts(session: MockSession | undefined, budgetMs = 25) {
  const exit = vi.fn();
  const cleanup = vi.fn();
  const killChildren = vi.fn();
  const opts: DurableTeardownOptions = {
    getSession: () => session,
    killChildren,
    cleanup,
    budgetMs,
    endSession: async () => session?.close(),
    exit,
  };
  const teardown = createDurableTeardown(opts);
  return { teardown, exit, cleanup, killChildren, opts: () => opts };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('createDurableTeardown', () => {
  it('shutdownViaSignal: salvages synchronously, cleans up, exits with the given code', async () => {
    const session = makeSession();
    const { teardown, exit, cleanup, killChildren } = makeOpts(session);

    await teardown.shutdownViaSignal(143);

    expect(killChildren).toHaveBeenCalledOnce();
    // Salvage ran BEFORE cleanup (buffer must be safe before terminal work).
    expect(session.flushSync.mock.invocationCallOrder[0]!).toBeLessThan(
      cleanup.mock.invocationCallOrder[0]!,
    );
    // Close was attempted and awaited before exit.
    expect(session.close).toHaveBeenCalled();
    expect(cleanup.mock.invocationCallOrder[0]!).toBeLessThan(exit.mock.invocationCallOrder[0]!);
    expect(exit).toHaveBeenCalledWith(143);
  });

  it('shutdownViaSignal: waits for a slow-but-resolving close instead of exiting early', async () => {
    let resolveClose: (() => void) | undefined;
    const session = makeSession({
      close: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveClose = resolve;
          }),
      ) as unknown as Mock<() => Promise<void>>,
    });
    const { teardown, exit } = makeOpts(session, 5_000);

    const done = teardown.shutdownViaSignal(130);
    // Close has been started but not resolved — give the race a chance to
    // wrongly pick the timeout path if the implementation ignored close().
    await sleep(30);
    expect(exit).not.toHaveBeenCalled();

    resolveClose?.();
    await done;
    expect(exit).toHaveBeenCalledWith(130);
  });

  it('shutdownViaSignal: exits after the bounded budget when close hangs forever', async () => {
    const session = makeSession({
      close: vi.fn(() => new Promise<void>(() => {})) as unknown as Mock<() => Promise<void>>,
    });
    const { teardown, exit } = makeOpts(session, 25);

    const done = teardown.shutdownViaSignal(143);
    await sleep(80);
    await done;

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(143);
  });

  it('shutdownViaSignal: a rejecting close still reaches exit (and does not throw)', async () => {
    const session = makeSession({
      close: vi.fn().mockRejectedValue(new Error('datasync failed')) as unknown as Mock<
        () => Promise<void>
      >,
    });
    const { teardown, exit } = makeOpts(session);

    await expect(teardown.shutdownViaSignal(1)).resolves.toBeUndefined();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('awaitDurableFlush: runs salvage + cleanup + flush but NEVER exits (natural path)', async () => {
    const session = makeSession();
    const { teardown, exit, cleanup } = makeOpts(session);

    await teardown.awaitDurableFlush();

    expect(session.flushSync).toHaveBeenCalled();
    expect(session.flush).toHaveBeenCalled();
    // The host still writes to it.
    expect(session.close).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
  });

  it('salvageSync: calls flushSync through getSession and swallows its failures', () => {
    const throwing = makeSession({
      flushSync: vi.fn(() => {
        throw new Error('fd closed');
      }) as unknown as Mock<() => void>,
    });
    const { teardown } = makeOpts(throwing);
    expect(() => teardown.salvageSync()).not.toThrow();

    const absent = makeOpts(undefined);
    expect(() => absent.teardown.salvageSync()).not.toThrow();
  });

  it('a signal ends the session once and holds up the natural path until it is closed', async () => {
    let closed: (() => void) | undefined;
    const session = makeSession({
      close: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            closed = resolve;
          }),
      ) as unknown as Mock<() => Promise<void>>,
    });
    const { teardown } = makeOpts(session, 5_000);
    let natural = false;
    // The unmount of a signal may get here before or after the signal itself.
    const before = teardown.awaitDurableFlush().then(() => {
      natural = true;
    });
    const signals = [teardown.shutdownViaSignal(143), teardown.shutdownViaSignal(143)];
    const after = teardown.awaitDurableFlush().then(() => {
      natural = true;
    });
    await sleep(20);
    expect(natural).toBe(false);
    closed?.();
    await Promise.all([before, after, ...signals]);
    expect(session.close).toHaveBeenCalledOnce();
  });

  it('cleanup failures do not block the exit path', async () => {
    const session = makeSession();
    const { exit } = makeOpts(session);
    // Replace cleanup with a throwing one via a second instance sharing exit.
    const broken = createDurableTeardown({
      getSession: () => session,
      cleanup: () => {
        throw new Error('stdout detached');
      },
      budgetMs: 25,
      endSession: () => session.close(),
      exit,
    });

    await broken.shutdownViaSignal(70);

    expect(exit).toHaveBeenCalledWith(70);
  });
});
