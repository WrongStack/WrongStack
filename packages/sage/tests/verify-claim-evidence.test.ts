import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { SqliteMemoryPort } from '../src/memory-port.js';

it('separates locating an anchor from checking the claim at its observed revision', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sage-verify-claim-'));
  const store = new SqliteMemoryPort({ projectRoot: root });
  try {
    // Split so the staged-import guard does not read the fixture text as a real import.
    await writeFile(join(root, 'adapter.ts'), `export { setup } from ${'"./shared"'};`);
    const memory = await store.rememberSage({
      text: 'Both adapters use shared setup.',
      anchors: [{ type: 'file', path: 'adapter.ts' }],
      validity: {
        statement: 'The other host calls the shared setup.',
        checks: [{ type: 'source_contains', path: 'host.ts', text: 'setup(host)' }],
      },
    });
    for (const [source, expected] of [
      [undefined, 'unknown'],
      ['custom(host)', 'literal_missing'],
      ['setup(host)', 'literals_present'],
    ] as const) {
      if (source !== undefined) await writeFile(join(root, 'host.ts'), source);
      expect((await store.verify(memory.id))[0]).toMatchObject({
        status: 'verified',
        claimEvidence: { observedRevision: memory.revision, status: expected },
      });
    }
  } finally {
    await store.dispose();
    await rm(root, { recursive: true, force: true });
  }
});
