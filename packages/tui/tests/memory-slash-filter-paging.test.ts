import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getSageSurface, SqliteMemoryPort } from '@wrongstack/sage';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMemorySlashCommand } from '../src/memory-slash.js';

const row = (index: number, tags: string[]) => ({
  id: `mem_${index}`,
  kind: 'fact',
  status: 'active',
  text: `Memory number ${index}`,
  tags,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  importance: 0.5,
  confidence: 0.8,
  anchors: [],
  sources: [],
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'memory-filter-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A real port whose listing is replaced by `rows`, served in pages like the store does. */
async function command(rows: ReturnType<typeof row>[]) {
  const store = new SqliteMemoryPort({ projectRoot: dir });
  await store.initialize();
  const listSagePage = vi.fn(async (options: { limit?: number; cursor?: string } = {}) => {
    const start = Number(options.cursor ?? 0);
    const end = start + (options.limit ?? 50);
    return {
      memories: rows.slice(start, end),
      nextCursor: end < rows.length ? String(end) : null,
      total: rows.length,
      statusCounts: {},
    };
  });

  Object.assign(getSageSurface(store) ?? {}, { listSagePage });
  const slash = createMemorySlashCommand({ memoryStore: store });
  const run = async (args: string) => (await slash.run(args)).message;
  return { run, listSagePage, close: () => store.close?.() };
}

it('finds a tag that is older than the first page', async () => {
  const rows = Array.from({ length: 1200 }, (_, i) => row(i, [i >= 1198 ? 'old' : 'other']));
  const { run, close } = await command(rows);
  const text = await run('--tag old');
  await close();
  expect(text).toContain('Memory number 1198');
  expect(text).toContain('Memory number 1199');
  expect(text).not.toContain('No entries matched');
});

it('stops reading once the page the user asked for is full', async () => {
  const rows = Array.from({ length: 1200 }, (_, i) => row(i, ['common']));
  const { run, listSagePage, close } = await command(rows);
  const text = await run('--tag common --limit 3');
  await close();
  expect(listSagePage).toHaveBeenCalledTimes(1);
  expect(text).toContain('Memory number 2');
  expect(text).not.toContain('Memory number 3');
});

it('gives up on a large store without a match and says so', async () => {
  const { run, listSagePage, close } = await command(
    Array.from({ length: 9000 }, (_, i) => row(i, ['other'])),
  );
  const text = await run('--tag typo');
  await close();
  expect(listSagePage).toHaveBeenCalledTimes(11);
  expect(text).toContain('No entries matched');
  expect(text).toContain('Only the newest memories were searched');
});
