import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { TechStackEngine } from '../src/service/techstack-engine.js';
import { TechStackStore } from '../src/store/sqlite.js';

it.each([false, true])('persists only a non-cancelled inventory (cancel: %s)', async (cancel) => {
  const targetRoot = mkdtempSync(join(tmpdir(), 'techstack-inventory-'));
  const store = new TechStackStore({ projectSlug: 'fixture', dbPath: ':memory:' });
  try {
    writeFileSync(
      join(targetRoot, 'package.json'),
      JSON.stringify({ name: 'fixture', dependencies: { lodash: '4.17.21' } }),
    );
    const controller = new AbortController();
    let reachedLast = false;
    const run = new TechStackEngine(store).analyze('fixture', {
      targetRoot,
      depth: 'inventory',
      jobId: 'fixture-job',
      signal: controller.signal,
      onProgress(phase, completed, total) {
        if (phase === 'inventorying' && total > 0 && completed === total) {
          reachedLast = true;
          if (cancel) controller.abort();
        }
      },
    });
    if (cancel) {
      await expect(run).rejects.toMatchObject({ name: 'AbortError' });
      expect(reachedLast).toBe(true);
      expect(store.getJob('fixture-job')?.status).toBe('cancelled');
      expect(
        store.listSnapshots('fixture'),
        'cancelled inventory must not save a snapshot',
      ).toHaveLength(0);
    } else {
      const { snapshot } = await run;
      expect(reachedLast).toBe(true);
      expect(snapshot.dependencies.map((dep) => dep.name)).toContain('lodash');
      expect(store.listSnapshots('fixture').map((row) => row.id)).toEqual([snapshot.id]);
    }
  } finally {
    store.close();
    rmSync(targetRoot, { recursive: true, force: true });
  }
});
