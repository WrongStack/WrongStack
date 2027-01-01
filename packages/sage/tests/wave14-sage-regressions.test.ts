import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SqliteSageStore } from '../src/sqlite-store.js';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Wave 14 SAGE regressions (F1233-F1235)', () => {
  it('F1233: hygiene() scans the corpus while public listMemories({ limit: 0 }) stays empty', async () => {
    const base = await makeTempDir('w14-f1233-');
    const targetFile = path.join(base, 'src', 'config.ts');
    await fs.mkdir(path.dirname(targetFile), { recursive: true });
    await fs.writeFile(targetFile, 'export const x = 1;\n', 'utf8');

    const store = new SqliteSageStore({
      projectRoot: base,
      dbPath: path.join(base, 'sage.sqlite'),
    });
    try {
      const mem = await store.rememberSage({
        text: 'Config exports x = 1.',
        kind: 'fact',
        anchors: [{ type: 'file', path: 'src/config.ts' }],
      });
      await fs.unlink(targetFile);

      const report = await store.hygiene({ verify: true });
      expect(report.examined).toBeGreaterThanOrEqual(1);
      expect(report.staled).toBeGreaterThanOrEqual(1);
      expect((await store.getSage(mem.id))?.status).toBe('stale');
      expect(await store.listMemories({ limit: 0 })).toEqual([]);
    } finally {
      store.close();
    }
  });

  it('F1234: recoverSage and backfillRecoverable distinguish memories by audience and validity', async () => {
    const base = await makeTempDir('w14-f1234-');
    const store = new SqliteSageStore({
      projectRoot: base,
      dbPath: path.join(base, 'sage.sqlite'),
    });
    try {
      await store.rememberSage({
        text: 'Always run strict typecheck before merging PRs.',
        scope: 'project',
        kind: 'convention',
        audience: { roles: ['reviewer'] },
      });
      const general = await store.rememberSage({
        text: 'Always run strict typecheck before merging PRs.',
        scope: 'project',
        kind: 'convention',
      });
      await store.deleteSage(general.id, 'test', { force: true });

      const preview = await store.backfillRecoverable({
        filter: { ids: [general.id] },
        dryRun: true,
      });
      expect(preview.recoverable).toBe(1);

      const recovered = await store.recoverSage(general.id);
      expect(recovered.id).toBe(general.id);
      expect((await store.getSage(general.id))?.status).toBe('active');
    } finally {
      store.close();
    }
  });

  it('F1235: consolidateLegacySqliteMemory does not merge across scope, ownerSessionId, or audience', async () => {
    const base = await makeTempDir('w14-f1235-');
    const store = new SqliteSageStore({
      projectRoot: base,
      dbPath: path.join(base, 'sage.sqlite'),
    });
    try {
      const proj = await store.rememberSage({
        text: 'Use bun run typecheck before committing.',
        scope: 'project',
        kind: 'convention',
        importance: 0.5,
      });
      const sess = await store.rememberSage({
        text: 'Use bun run typecheck before committing.',
        scope: 'session',
        ownerSessionId: 'sess-A',
        kind: 'convention',
        importance: 0.9,
      });
      const aud = await store.rememberSage({
        text: 'Use bun run typecheck before committing.',
        scope: 'project',
        kind: 'convention',
        audience: { roles: ['reviewer'] },
        importance: 0.95,
      });

      await store.consolidate('project-memory');

      expect((await store.getSage(proj.id))?.status).toBe('active');
      expect((await store.getSage(sess.id))?.status).toBe('active');
      expect((await store.getSage(aud.id))?.status).toBe('active');
    } finally {
      store.close();
    }
  });
});
