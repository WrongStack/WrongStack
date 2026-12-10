/**
 * Regression tests for Chronicle project-server shutdown cleanup:
 * - F79: a file observer that finishes starting after `stop()` is closed
 *   immediately instead of leaking live watch handles.
 * - F80: `stop()` closes an opened `ChronicleSqliteJournal` handle rather
 *   than only awaiting `flushJournals()`.
 */
import * as fs from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

type FakeObserver = {
  watchedFiles: number;
  noteToolMutation: () => void;
  close: () => Promise<void>;
};

let nextObserverGate: Deferred<FakeObserver> | null = null;
let lastObserverRecord: { closeCalls: number; noteCalls: number; observer: FakeObserver } | null =
  null;

function makeFakeObserver() {
  const record = {
    closeCalls: 0,
    noteCalls: 0,
    observer: {
      watchedFiles: 1,
      noteToolMutation: () => {
        record.noteCalls += 1;
      },
      close: async () => {
        record.closeCalls += 1;
      },
    },
  };
  lastObserverRecord = record;
  return record;
}

vi.mock('../src/file-observer.js', () => ({
  startChronicleFileObserver: async () => {
    if (nextObserverGate) {
      const gate = nextObserverGate;
      nextObserverGate = null;
      return gate.promise;
    }
    return makeFakeObserver().observer;
  },
}));

const { chronicleProjectServerEndpoint, chronicleProjectServerMetadataPath } = await import(
  '../src/project-server-endpoint.js'
);
const { ChronicleSqliteJournal } = await import('../src/sqlite-journal.js');
const {
  connectFrame,
  importDaemonInstance,
  makeTempRoot,
  waitForEndpointClosed,
  waitForMetadataFile,
} = await import('../../core/tests/helpers/project-server-harness.js');

afterEach(() => {
  nextObserverGate = null;
  lastObserverRecord = null;
  vi.restoreAllMocks();
});

async function startTestDaemon(seed: number, label: string) {
  const fixture = await makeTempRoot(label);
  const endpoint = chronicleProjectServerEndpoint(fixture.root);
  const metadataPath = chronicleProjectServerMetadataPath(fixture.root);
  const prevIdle = process.env['WRONGSTACK_CHRONICLE_SERVER_IDLE_MS'];
  const prevSqlite = process.env['WRONGSTACK_CHRONICLE_SQLITE'];
  process.env['WRONGSTACK_CHRONICLE_SERVER_IDLE_MS'] = '60000';
  delete process.env['WRONGSTACK_CHRONICLE_SQLITE'];
  try {
    await importDaemonInstance(
      '../../../chronicle/src/project-server.ts',
      [
        '--project-root',
        fixture.root,
        '--global-root',
        `${fixture.root}-global`,
        '--project-id',
        label,
        '--project-dir',
        fixture.root,
        '--workspace-id',
        `${label}-ws`,
      ],
      seed,
    );
  } finally {
    if (prevIdle === undefined) delete process.env['WRONGSTACK_CHRONICLE_SERVER_IDLE_MS'];
    else process.env['WRONGSTACK_CHRONICLE_SERVER_IDLE_MS'] = prevIdle;
    if (prevSqlite === undefined) delete process.env['WRONGSTACK_CHRONICLE_SQLITE'];
    else process.env['WRONGSTACK_CHRONICLE_SQLITE'] = prevSqlite;
  }
  const meta = await waitForMetadataFile<{ authToken: string }>(metadataPath);
  return { fixture, endpoint, authToken: meta.authToken };
}

describe('Chronicle project-server stop() resource cleanup', () => {
  it('closes a file observer that resolves after stop() has already completed', async () => {
    const gate = deferred<FakeObserver>();
    nextObserverGate = gate;

    const { fixture, endpoint, authToken } = await startTestDaemon(Date.now(), 'stop-watcher-race');
    const client = await connectFrame(endpoint);
    try {
      expect((await client.nextFrame()).type).toBe('hello');
      client.socket.write(
        `${JSON.stringify({ type: 'shutdown', id: 1, reason: 'test', authToken })}\n`,
      );
      expect((await client.nextFrame()).ok).toBe(true);
    } finally {
      client.socket.destroy();
    }
    await waitForEndpointClosed(endpoint);

    const record = makeFakeObserver();
    gate.resolve(record.observer);
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    expect(record.closeCalls).toBe(1);
    expect(record.noteCalls).toBe(0);

    await fs.rm(fixture.root, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(`${fixture.root}-global`, { recursive: true, force: true }).catch(() => undefined);
  });

  it('closes an opened SQLite journal handle during stop()', async () => {
    const closeSpy = vi.spyOn(ChronicleSqliteJournal.prototype, 'close');
    const { fixture, endpoint, authToken } = await startTestDaemon(
      Date.now() + 1,
      'stop-sqlite-close',
    );
    const client = await connectFrame(endpoint);
    try {
      expect((await client.nextFrame()).type).toBe('hello');
      client.socket.write(
        `${JSON.stringify({ type: 'request', id: 1, op: 'ping', args: {}, authToken })}\n`,
      );
      expect((await client.nextFrame()).ok).toBe(true);

      client.socket.write(
        `${JSON.stringify({ type: 'shutdown', id: 2, reason: 'test', authToken })}\n`,
      );
      expect((await client.nextFrame()).ok).toBe(true);
    } finally {
      client.socket.destroy();
    }
    await waitForEndpointClosed(endpoint);
    await new Promise((r) => setTimeout(r, 50));

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(lastObserverRecord?.closeCalls).toBe(1);

    await fs.rm(fixture.root, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(`${fixture.root}-global`, { recursive: true, force: true }).catch(() => undefined);
  });
});
