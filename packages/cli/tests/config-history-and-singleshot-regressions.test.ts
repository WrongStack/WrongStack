import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runSingleShotDispatch } from '../src/boot/dispatch-singleshot.js';
import { appendHistory, getHistoryEntry, listHistory } from '../src/config-history.js';

describe('cli config-history concurrency & single-shot cleanup regressions', () => {
  it('F60: concurrent appendHistory calls preserve all snapshot files and index entries', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-cli-f60-'));
    const homeFn = () => dir;
    try {
      await appendHistory({ a: 0 }, { a: 1 }, 'seed', homeFn);
      const ids = await Promise.all(
        Array.from({ length: 4 }, (_, i) =>
          appendHistory({ a: i + 1 }, { a: i + 2 }, `conc-${i}`, homeFn),
        ),
      );
      const listed = await listHistory(homeFn);
      for (const id of ids) {
        expect(listed.some((e) => e.id === id)).toBe(true);
        const entry = await getHistoryEntry(id, homeFn);
        expect(entry?.id).toBe(id);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F62: runSingleShotDispatch cleans up signal/event listeners and restores abortLeader on setup throw', async () => {
    const sigintBefore = process.listenerCount('SIGINT');
    const sigtermBefore = process.listenerCount('SIGTERM');
    const origAbort = () => false;
    const interruptController = { abortLeader: origAbort };
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const events = {
      on(ev: string, fn: (...args: unknown[]) => void) {
        const s = listeners.get(ev) ?? new Set();
        s.add(fn);
        listeners.set(ev, s);
        return () => s.delete(fn);
      },
      emit() {},
    };

    await expect(
      runSingleShotDispatch({
        agent: {
          ctx: { session: { id: 's1' }, provider: { id: 'p' }, model: 'm', cwd: '/tmp' },
          run: async () => ({ status: 'done', finalText: 'ok', iterations: 1 }),
        },
        query: 'hello',
        flags: { 'json-schema': '{invalid', 'max-budget-usd': '1' },
        tokenCounter: {
          total: () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }),
          estimateCost: () => ({ total: 0 }),
        },
        renderer: { render: () => {}, flush: () => {} },
        events,
        interruptController,
        writeOut: () => {},
      } as never),
    ).rejects.toThrow(SyntaxError);

    expect(process.listenerCount('SIGINT')).toBe(sigintBefore);
    expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore);
    expect(interruptController.abortLeader).toBe(origAbort);
    expect(listeners.get('token.accounted')?.size ?? 0).toBe(0);
  });
});
