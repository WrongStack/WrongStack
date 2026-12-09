import { afterEach, describe, expect, it, vi } from 'vitest';

const Harness = vi.hoisted(() => {
  class FakeSocket {
    destroyed = false;
    private readonly listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    on(event: string, listener: (...args: unknown[]) => void): this {
      const set = this.listeners.get(event) ?? new Set();
      set.add(listener);
      this.listeners.set(event, set);
      return this;
    }
    emit(event: string, ...args: unknown[]): void {
      for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
    }
    write(): boolean {
      return true;
    }
    destroy(): this {
      this.destroyed = true;
      return this;
    }
  }
  return { sockets: [] as FakeSocket[], spawnCalls: 0, FakeSocket };
});

vi.mock('node:net', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:net')>();
  return {
    ...actual,
    createConnection: () => {
      const socket = new Harness.FakeSocket();
      Harness.sockets.push(socket);
      return socket as never;
    },
  };
});

vi.mock('../src/project-server-launch.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/project-server-launch.js')>();
  return {
    ...actual,
    spawnDetachedServer: () => {
      Harness.spawnCalls += 1;
    },
  };
});

const { ProjectServerConnection } = await import('../src/project-server-frames-support.js');

const ROOT_ = '/tmp/project-server-election-close-race';

async function flush(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  Harness.sockets.length = 0;
  Harness.spawnCalls = 0;
});

describe('project-server election teardown', () => {
  it('recovers a failed first attempt with one spawn when the owner is live', async () => {
    vi.useFakeTimers();
    const connection = new ProjectServerConnection(ROOT_, undefined, 'fake-endpoint');
    void connection
      .call('stats', { projectRoot: ROOT_ }, { timeoutMs: 1000 })
      .catch(() => undefined);
    await flush();
    expect(Harness.sockets).toHaveLength(1);

    Harness.sockets[0]!.emit('error', new Error('first connect failed'));
    await flush();
    expect(Harness.spawnCalls).toBe(1);
    connection.close();
  });

  it('does not spawn or reopen after close during the election', async () => {
    vi.useFakeTimers();
    const connection = new ProjectServerConnection(ROOT_, undefined, 'fake-endpoint');
    void connection
      .call('stats', { projectRoot: ROOT_ }, { timeoutMs: 1000 })
      .catch(() => undefined);
    await flush();
    expect(Harness.sockets).toHaveLength(1);

    connection.close();
    await flush();

    expect(Harness.spawnCalls).toBe(0);
    expect(Harness.sockets).toHaveLength(1);
  });

  it('F29: starts a fresh election when call() follows close() during election backoff', async () => {
    vi.useFakeTimers();
    const connection = new ProjectServerConnection(ROOT_, undefined, 'fake-endpoint');
    const c1 = connection
      .call('stats', { projectRoot: ROOT_ }, { timeoutMs: 1000 })
      .catch((e) => e);
    await flush();
    expect(Harness.sockets).toHaveLength(1);

    Harness.sockets[0]!.emit('error', new Error('first connect failed'));
    await flush();

    connection.close();
    const c2 = connection
      .call('stats', { projectRoot: ROOT_ }, { timeoutMs: 1000 })
      .catch((e) => e);
    await flush();

    expect(Harness.sockets).toHaveLength(2);
    connection.close();
    await vi.advanceTimersByTimeAsync(100);
    await Promise.all([c1, c2]);
  });
});
