import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoomError } from '../src/errors.js';
import { RunStore } from '../src/journal/run-store.js';
import { acquireLease, waitForLease } from '../src/locks/pid-lease.js';

const dirs: string[] = [];

afterEach(async () => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) await fsp.rm(dir, { recursive: true, force: true });
  }
});

describe('loom lease ownership and journal corruption invariants', () => {
  it('preserves a complete final event when appending its newline fails', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'loom-journal-repair-'));
    dirs.push(dir);
    const store = new RunStore(dir);
    const runId = 'lr_20261210000000_abcdef';
    await fsp.mkdir(store.runDir(runId));
    const file = path.join(store.runDir(runId), 'events.jsonl');
    const event = '{"seq":1,"type":"run.started"}';
    await fsp.writeFile(file, event);

    const failure = Object.assign(new Error('no space left'), { code: 'ENOSPC' });
    const append = vi.spyOn(fsp, 'appendFile').mockRejectedValueOnce(failure);
    try {
      const observed = await store.repairTail(runId).catch((error: unknown) => error);
      expect(await fsp.readFile(file, 'utf8')).toBe(event);
      expect(observed).toBe(failure);
    } finally {
      append.mockRestore();
    }
  });

  it('fails closed on release when lease file is unwritten or replaced by a newer generation', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'loom-lease-reg-'));
    dirs.push(dir);

    const emptyRace = path.join(dir, 'empty.lock');
    const releaseA = await acquireLease(emptyRace, 'owner-a', { pid: 11111, isAlive: () => false });
    await fsp.writeFile(emptyRace, '');
    await releaseA();
    expect(
      await fsp.stat(emptyRace).then(
        () => true,
        () => false,
      ),
    ).toBe(true);

    const genRace = path.join(dir, 'gen.lock');
    const releaseB = await acquireLease(genRace, 'same', { pid: 11111, isAlive: () => false });
    await fsp.writeFile(
      genRace,
      JSON.stringify({ ownerId: 'same', pid: 11111, acquiredAt: Date.now() + 60_000 }),
    );
    await releaseB();
    expect(
      await fsp.stat(genRace).then(
        () => true,
        () => false,
      ),
    ).toBe(true);
  });

  it('rejects corrupt non-torn journal lines instead of silently dropping them', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'loom-journal-reg-'));
    dirs.push(dir);
    const store = new RunStore(dir);
    const runId = 'lr_20261208000002_abcdef';
    await fsp.mkdir(path.join(dir, runId, 'nodes'), { recursive: true });
    const eventsPath = path.join(dir, runId, 'events.jsonl');

    await fsp.writeFile(
      eventsPath,
      '{"seq":1,"type":"run.started","at":"2026-01-01T00:00:00Z"}\n{CORRUPT\n{"seq":3,"type":"run.finished","status":"succeeded","at":"2026-01-01T00:00:01Z"}',
      'utf8',
    );
    await expect(store.events(runId)).rejects.toThrow(LoomError);

    await fsp.writeFile(
      eventsPath,
      '{"seq":1,"type":"run.started","at":"2026-01-01T00:00:00Z"}\n{CORRUPT_COMPLETE\n',
      'utf8',
    );
    await expect(store.events(runId)).rejects.toThrow(LoomError);

    // Genuine torn final line (no trailing newline) remains tolerated.
    await fsp.writeFile(
      eventsPath,
      '{"seq":1,"type":"run.started","at":"2026-01-01T00:00:00Z"}\n{"seq":2,"type":"node.sta',
      'utf8',
    );
    expect(await store.events(runId)).toHaveLength(1);
  });

  it('aborts waitForLease promptly when signal fires during poll sleep', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'loom-wait-abort-'));
    dirs.push(dir);
    const lockFile = path.join(dir, 'run.lock');
    const release = await acquireLease(lockFile, 'holder', { isAlive: () => true });
    try {
      const ac = new AbortController();
      const waitPromise = waitForLease(lockFile, 'waiter', ac.signal, {
        pollMs: 30_000,
        isAlive: () => true,
        onWait: () => queueMicrotask(() => ac.abort()),
      });
      await expect(
        Promise.race([
          waitPromise,
          new Promise((_, reject) => setTimeout(() => reject(new Error('hung')), 500)),
        ]),
      ).rejects.toMatchObject({ kind: 'cancelled' });
    } finally {
      await release();
    }
  });
});
