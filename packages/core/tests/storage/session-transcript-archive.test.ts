import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SessionEvent } from '@wrongstack/contracts/types/session';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SessionCatalogStore } from '../../src/session-catalog/store.js';
import { DefaultSessionStore } from '../../src/storage/session-store.js';

let tmp: string;
let store: DefaultSessionStore;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-sess-archive-'));
  store = new DefaultSessionStore({
    dir: tmp,
    storage: {
      hotKeepSessions: 1,
      archiveAfterDays: 0,
      autoArchive: false,
      includeSubagents: true,
    },
  });
});

afterEach(async () => {
  await store.dispose?.();
  await fs.rm(tmp, { recursive: true, force: true });
});

function startEvent(id: string, ts: string): SessionEvent {
  return { type: 'session_start', ts, id, model: 'm', provider: 'p' };
}

async function writeClosedSession(id: string, ts: string, user: string): Promise<void> {
  const writer = await store.create({ id, model: 'm', provider: 'p' });
  await writer.append(startEvent(id, ts));
  await writer.append({ type: 'user_input', ts, content: user });
  await writer.append({
    type: 'llm_response',
    ts,
    content: [{ type: 'text', text: 'ok' }],
    stopReason: 'end_turn',
    usage: { input: 10, output: 4 },
    model: 'm',
    provider: 'p',
  });
  await writer.append({
    type: 'session_end',
    ts,
    usage: { input: 10, output: 4 },
  });
  await writer.close();
}

describe('session transcript archive', () => {
  it('loads a gzip-only journal without rehydrating', async () => {
    const id = '2020-01-01/cold-load';
    await writeClosedSession(id, '2020-01-01T00:00:00.000Z', 'remember this prompt');
    const archived = await store.archive(id);
    expect(archived.action).toBe('archived');
    expect(archived.compressedBytes).toBeGreaterThan(0);
    await expect(fs.stat(path.join(tmp, `${id}.jsonl`))).rejects.toBeDefined();
    await expect(fs.stat(path.join(tmp, `${id}.jsonl.gz`))).resolves.toMatchObject({
      size: expect.any(Number),
    });

    const data = await store.load(id);
    expect(
      data.events.some(
        (event) =>
          event.type === 'user_input' && String(event.content).includes('remember this prompt'),
      ),
    ).toBe(true);
    await expect(fs.stat(path.join(tmp, `${id}.jsonl.gz`))).resolves.toBeDefined();
    await expect(fs.stat(path.join(tmp, `${id}.jsonl`))).rejects.toBeDefined();
  });

  it('replaces a leftover gzip dest atomically (Windows rename-over-file)', async () => {
    const id = 'replace-dest';
    await writeClosedSession(id, '2020-01-01T00:00:00.000Z', 'replace dest');
    const dest = path.join(tmp, `${id}.jsonl.gz`);
    await fs.writeFile(dest, 'stale-not-gzip');
    const archived = await store.archive(id);
    expect(archived.action).toBe('archived');
    const data = await store.load(id);
    expect(
      data.events.some(
        (event) => event.type === 'user_input' && String(event.content).includes('replace dest'),
      ),
    ).toBe(true);
  });

  it('rehydrates on resume so the writer can append', async () => {
    const id = '2020-01-01/cold-resume';
    await writeClosedSession(id, '2020-01-01T00:00:00.000Z', 'resume me');
    await store.archive(id);
    const resumed = await store.resume(id);
    await expect(fs.stat(path.join(tmp, `${id}.jsonl`))).resolves.toBeDefined();
    await expect(fs.stat(path.join(tmp, `${id}.jsonl.gz`))).rejects.toBeDefined();
    await resumed.writer.append({
      type: 'user_input',
      ts: new Date().toISOString(),
      content: 'continued',
    });
    await resumed.writer.close();
    const data = await store.load(id);
    expect(data.events.some((event) => event.type === 'session_resumed')).toBe(true);
  });

  it('reports corrupt companion transcripts when a hot session is rehydrated', async () => {
    const id = 'hot-corrupt-companion';
    await writeClosedSession(id, new Date().toISOString(), 'hot session');
    const companionDir = path.join(tmp, id);
    await fs.mkdir(companionDir, { recursive: true });
    await fs.writeFile(path.join(companionDir, 'child.jsonl.gz'), 'not gzip');

    await expect(store.rehydrate(id)).rejects.toThrow();
  });

  it('keeps list() storage state in sync across archive and rehydrate', async () => {
    const id = '2020-01-01/storage-state-sync';
    await writeClosedSession(id, '2020-01-01T00:00:00.000Z', 'state sync');
    await store.archive(id);
    // list() merges scanned rows (built from the per-session manifests) over
    // index rows, so the manifest itself must carry the cold decoration or the
    // archive state is invisible to every picker.
    const cold = (await store.list(10)).find((row) => row.id === id);
    expect(cold?.storageState).toBe('cold');
    expect(cold?.codec).toBe('gzip');

    await store.rehydrate(id);
    const hot = (await store.list(10)).find((row) => row.id === id);
    expect(hot?.storageState).toBe('hot');
    expect(hot?.codec).toBeUndefined();
  });

  it('keeps file activity for an idle transcript without a start marker', async () => {
    const file = path.join(tmp, 'blank.jsonl');
    const mtime = new Date('2020-01-02T00:00:00.000Z');
    await fs.writeFile(file, '\n');
    await fs.utimes(file, mtime, mtime);
    await writeClosedSession('recent', new Date().toISOString(), 'recent');

    expect((await store.archiveIdle()).archived).toBe(1);
    expect((await store.list(10)).find((row) => row.id === 'blank')).toMatchObject({
      storageState: 'cold',
      lastActivityAt: mtime.toISOString(),
    });
  });

  it('uses the resume marker when an idle transcript has no original start', async () => {
    const id = 'resumed';
    const ts = '2020-01-01T00:00:00.000Z';
    const event: SessionEvent = { type: 'session_resumed', id, ts, model: 'm', provider: 'p' };
    const file = path.join(tmp, 'resumed.jsonl');
    await fs.writeFile(file, JSON.stringify(event) + '\n');
    await fs.utimes(file, new Date(ts), new Date(ts));
    await writeClosedSession('recent', new Date().toISOString(), 'recent');

    expect((await store.archiveIdle()).archived).toBe(1);
    expect((await store.list(10)).find((row) => row.id === id)).toMatchObject({
      storageState: 'cold',
      startedAt: ts,
      model: 'm',
      provider: 'p',
    });
  });

  it('archiveIdle keeps the newest session hot and gzips the rest', async () => {
    await writeClosedSession('old-a', '2020-01-01T00:00:00.000Z', 'old a');
    await writeClosedSession('old-b', '2020-01-02T00:00:00.000Z', 'old b');
    await writeClosedSession('new-c', new Date().toISOString(), 'new c');
    const result = await store.archiveIdle();
    expect(result.archived).toBeGreaterThanOrEqual(2);
    await expect(fs.stat(path.join(tmp, 'old-a.jsonl.gz'))).resolves.toBeDefined();
    await expect(fs.stat(path.join(tmp, 'old-b.jsonl.gz'))).resolves.toBeDefined();
    await expect(fs.stat(path.join(tmp, 'new-c.jsonl'))).resolves.toBeDefined();
  });

  it('backfill gzips existing logs immediately, ignoring the 7-day window', async () => {
    const delayed = new DefaultSessionStore({
      dir: tmp,
      storage: {
        hotKeepSessions: 1,
        archiveAfterDays: 7,
        autoArchive: false,
        includeSubagents: true,
      },
    });
    await writeClosedSession('recent-a', new Date().toISOString(), 'recent a');
    await writeClosedSession('recent-b', new Date().toISOString(), 'recent b');
    const withoutBackfill = await delayed.archiveIdle();
    expect(withoutBackfill.archived).toBe(0);
    await expect(fs.stat(path.join(tmp, 'recent-a.jsonl'))).resolves.toBeDefined();
    await expect(fs.stat(path.join(tmp, 'recent-b.jsonl'))).resolves.toBeDefined();

    const withBackfill = await delayed.archiveIdle({ backfill: true });
    expect(withBackfill.archived).toBeGreaterThanOrEqual(1);
    const aGz = await fs.stat(path.join(tmp, 'recent-a.jsonl.gz')).then(
      () => true,
      () => false,
    );
    const bGz = await fs.stat(path.join(tmp, 'recent-b.jsonl.gz')).then(
      () => true,
      () => false,
    );
    expect(aGz || bGz).toBe(true);
    await delayed.dispose?.();
  });

  it('runs a backfill that starts while a narrower archiveIdle is in flight', async () => {
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markStarted = (): void => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    let arm = false;
    let blocked = false;
    const delayed = new DefaultSessionStore({
      dir: tmp,
      storage: {
        hotKeepSessions: 1,
        archiveAfterDays: 7,
        autoArchive: false,
        includeSubagents: false,
      },
      isSessionInUse: async (id) => {
        if (arm && id === 'old-a' && !blocked) {
          blocked = true;
          markStarted();
          await gate;
        }
        return null;
      },
    });
    try {
      await writeClosedSession('old-a', '2020-01-01T00:00:00.000Z', 'old');
      await writeClosedSession('drop-new', '2026-09-01T00:00:00.000Z', 'drop');
      await writeClosedSession('keep-new', '2026-09-02T00:00:00.000Z', 'keep');
      const old = new Date('2020-01-01T00:00:00.000Z');
      const keep = new Date();
      const drop = new Date(keep.getTime() - 86_400_000);
      await fs.utimes(path.join(tmp, 'old-a.jsonl'), old, old);
      await fs.utimes(path.join(tmp, 'drop-new.jsonl'), drop, drop);
      await fs.utimes(path.join(tmp, 'keep-new.jsonl'), keep, keep);

      arm = true;
      const normal = delayed.archiveIdle();
      await started;
      const backfill = delayed.archiveIdle({ backfill: true });
      release();
      const [normalResult, backfillResult] = await Promise.all([normal, backfill]);

      expect(normalResult.archived).toBe(1);
      expect(backfillResult.archived).toBe(1);
      await expect(fs.stat(path.join(tmp, 'drop-new.jsonl.gz'))).resolves.toBeDefined();
      await expect(fs.stat(path.join(tmp, 'drop-new.jsonl'))).rejects.toBeDefined();
      await expect(fs.stat(path.join(tmp, 'keep-new.jsonl'))).resolves.toBeDefined();
    } finally {
      release();
      await delayed.dispose?.();
    }
  });

  it('honors an includeSubagents override while archiving the parent', async () => {
    await writeClosedSession('old-parent', '2020-01-01T00:00:00.000Z', 'parent');
    await writeClosedSession('keep-a', '2026-09-02T00:00:00.000Z', 'keep a');
    await writeClosedSession('keep-b', '2026-09-02T00:00:00.000Z', 'keep b');
    const companionDir = path.join(tmp, 'old-parent');
    await fs.mkdir(companionDir, { recursive: true });
    const companion = path.join(companionDir, 'child.jsonl');
    await fs.writeFile(
      companion,
      `${JSON.stringify(startEvent('old-parent/child', '2026-09-02T00:00:00.000Z'))}\n`,
    );
    const now = new Date();
    const old = new Date('2020-01-01T00:00:00.000Z');
    await fs.utimes(path.join(tmp, 'old-parent.jsonl'), old, old);
    await fs.utimes(path.join(tmp, 'keep-a.jsonl'), now, now);
    await fs.utimes(path.join(tmp, 'keep-b.jsonl'), now, now);
    await fs.utimes(companion, now, now);

    const result = await store.archiveIdle({
      includeSubagents: false,
      hotKeepSessions: 3,
      archiveAfterDays: 0,
    });

    expect(result.archived).toBe(1);
    await expect(fs.stat(path.join(tmp, 'old-parent.jsonl.gz'))).resolves.toBeDefined();
    await expect(fs.stat(companion)).resolves.toBeDefined();
    await expect(fs.stat(`${companion}.gz`)).rejects.toBeDefined();
  });

  it('skips live sessions', async () => {
    await writeClosedSession('live-old', '2020-01-01T00:00:00.000Z', 'live');
    const guarded = new DefaultSessionStore({
      dir: tmp,
      isSessionInUse: async (id) => (id === 'live-old' ? 'owner' : null),
      storage: { hotKeepSessions: 1, archiveAfterDays: 0, autoArchive: false },
    });
    const result = await guarded.archive('live-old');
    expect(result.action).toBe('skipped');
    await expect(fs.stat(path.join(tmp, 'live-old.jsonl'))).resolves.toBeDefined();
    await guarded.dispose?.();
  });

  it('rebuilds the catalog from gzip transcripts when a summary sidecar exists', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-catalog-gz-'));
    const id = '2020-01-01/catalog-gz';
    const sessionsDir = path.join(root, 'sessions');
    const catalog = new SessionCatalogStore(root);
    const nested = path.join(sessionsDir, '2020-01-01');
    await fs.mkdir(nested, { recursive: true });
    const jsonl = path.join(nested, 'catalog-gz.jsonl');
    await fs.writeFile(jsonl, `${JSON.stringify(startEvent(id, '2020-01-01T00:00:00.000Z'))}\n`);
    await fs.writeFile(
      path.join(nested, 'catalog-gz.summary.json'),
      JSON.stringify({
        id,
        title: 'gzip catalog',
        startedAt: '2020-01-01T00:00:00.000Z',
        model: 'm',
        provider: 'p',
        tokenTotal: 0,
      }),
    );
    const local = new DefaultSessionStore({ dir: sessionsDir, storage: { autoArchive: false } });
    await local.archive(id);
    await local.dispose?.();
    const rebuilt = catalog.rebuildCatalog();
    expect(rebuilt.indexed).toBe(1);
    const row = catalog.getSummary(id);
    expect(row?.storageState).toBe('cold');
    expect(row?.transcriptRelativePath).toBe(`${id}.jsonl.gz`);
    expect(row?.uncompressedSize).toBeGreaterThan(0);
    catalog.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('preserves cold session uncompressedSize, contentSha256, and archivedAt across rebuildCatalog and clears cold fields on rehydrate', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-catalog-cold-meta-'));
    const id = '2020-01-01/catalog-cold-meta';
    const sessionsDir = path.join(root, 'sessions');
    const catalog = new SessionCatalogStore(root);
    try {
      const nested = path.join(sessionsDir, '2020-01-01');
      await fs.mkdir(nested, { recursive: true });
      const jsonl = path.join(nested, 'catalog-cold-meta.jsonl');
      await fs.writeFile(jsonl, `${JSON.stringify(startEvent(id, '2020-01-01T00:00:00.000Z'))}\n`);
      await fs.writeFile(
        path.join(nested, 'catalog-cold-meta.summary.json'),
        JSON.stringify({
          id,
          title: 'cold meta',
          startedAt: '2020-01-01T00:00:00.000Z',
          model: 'm',
          provider: 'p',
          tokenTotal: 0,
        }),
      );
      const local = new DefaultSessionStore({ dir: sessionsDir, storage: { autoArchive: false } });
      const archived = await local.archive(id);
      const archivedAt = '2020-01-02T03:04:05.000Z';
      const contentSha256 = 'b'.repeat(64);
      const coldManifest = JSON.parse(
        await fs.readFile(path.join(nested, 'catalog-cold-meta.summary.json'), 'utf8'),
      );
      coldManifest.archivedAt = archivedAt;
      await fs.writeFile(
        path.join(nested, 'catalog-cold-meta.summary.json'),
        JSON.stringify(coldManifest),
      );
      catalog.upsertSummary(coldManifest, `${id}.jsonl.gz`, `${id}.summary.json`, {
        storageState: 'cold',
        codec: 'gzip',
        uncompressedSize: archived.uncompressedBytes,
        compressedSize: archived.compressedBytes,
        contentSha256,
        archivedAt,
      });

      catalog.rebuildCatalog();
      const rebuiltRow = catalog.getSummary(id);
      expect(rebuiltRow?.storageState).toBe('cold');
      expect(rebuiltRow?.uncompressedSize).toBe(archived.uncompressedBytes);
      expect(rebuiltRow?.compressedSize).toBe(archived.compressedBytes);
      expect(rebuiltRow?.contentSha256).toBe(contentSha256);
      expect(rebuiltRow?.archivedAt).toBe(archivedAt);

      await local.rehydrate(id);
      const indexContent = await fs.readFile(path.join(sessionsDir, '_index.jsonl'), 'utf8');
      const indexRows = indexContent
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      const latestIndexRow = indexRows.at(-1);
      expect(latestIndexRow?.storageState).toBe('hot');
      expect(latestIndexRow?.codec).toBeUndefined();
      expect(latestIndexRow?.archivedAt).toBeUndefined();

      const hotManifest = JSON.parse(
        await fs.readFile(path.join(nested, 'catalog-cold-meta.summary.json'), 'utf8'),
      );
      const hotRecord = catalog.upsertSummary(hotManifest, `${id}.jsonl`, `${id}.summary.json`, {
        storageState: 'hot',
        uncompressedSize: archived.uncompressedBytes,
        compressedSize: 0,
        archivedAt: null,
      });
      expect(hotRecord.storageState).toBe('hot');
      expect(hotRecord.codec).toBeUndefined();
      expect(hotRecord.archivedAt).toBeUndefined();
      await local.dispose?.();
    } finally {
      catalog.close();
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
