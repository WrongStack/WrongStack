/**
 * Hygiene merges near duplicates without an event per memory. The sweep has to
 * bring the vector row of the surviving memory up to its new text.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { SqliteMemoryPort } from '@wrongstack/sage';
import { expect, it } from 'vitest';
import { forgetStaleSageMirrors, VectorMemoryStore } from '../src/index.js';
import { FakeEmbeddingProvider } from './fake-provider.js';

it('refreshes a row whose memory changed without an event', async () => {
  const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wrongstack-vm-refresh-'));
  const port = new SqliteMemoryPort({ projectRoot, events: new EventBus() });
  await port.initialize();
  const store = new VectorMemoryStore({
    provider: new FakeEmbeddingProvider({ dimensions: 32 }),
    projectRoot,
  });
  try {
    const memory = await port.rememberSage({
      text: 'The queue worker retries a failed job three times.',
      tags: ['queue', 'retry'],
    });
    const mirror = (id: string, text: string, tags: string[]) =>
      store.remember({
        text,
        tags,
        scope: 'project',
        kind: 'note',
        metadata: { source: 'sage', sageId: id },
      });
    await mirror(memory.id, 'The queue worker retries.', ['queue']);
    const other = await port.rememberSage({ text: 'Release tags start with the letter v.' });
    const same = await mirror(other.id, other.text, other.tags);

    expect(await forgetStaleSageMirrors(store, port)).toEqual({ scanned: 2, removed: 0 });

    expect(store.list()).toHaveLength(2);
    expect(store.findBySageId(memory.id)).toMatchObject({
      text: memory.text,
      tags: memory.tags,
      metadata: { sageId: memory.id },
    });
    expect(store.findBySageId(memory.id)?.vector).toBeDefined();
    // A row that is up to date is not written again.
    expect(store.findBySageId(other.id)?.id).toBe(same.id);
  } finally {
    store.close();
    await port.dispose();
    await fs.rm(projectRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
