import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readLedgerEntries } from '../src/slash-commands/brain-status.js';

it('distinguishes a ledger read failure from a missing or empty file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'brain-ledger-'));
  try {
    const path = join(dir, 'ledger.jsonl');
    expect(await readLedgerEntries(path, 3)).toContain('No ledger entries yet');
    await writeFile(path, '');
    expect(await readLedgerEntries(path, 3)).toContain('(empty)');
    const failure = await readLedgerEntries(dir, 3);
    expect(failure).toContain('Cannot read Brain ledger');
    expect(failure).toContain(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it.each([
  { at: 1, kind: 42 },
  { at: 1, kind: 'denied', question: { length: 80 } },
  { at: 1, kind: 'intervention', detail: { length: 80 } },
])('skips malformed ledger row $kind without losing neighboring decisions', async (bad) => {
  const dir = await mkdtemp(join(tmpdir(), 'brain-ledger-'));
  try {
    const path = join(dir, 'ledger.jsonl');
    const rows = [
      { at: 1, requestId: 'a', kind: 'answered', question: 'first question' },
      bad,
      { at: 2, requestId: 'b', kind: 'outcome', outcome: 'success', detail: 'last detail' },
    ];
    await writeFile(path, rows.map((row) => JSON.stringify(row)).join('\n'));
    const view = await readLedgerEntries(path, 3);
    expect(view).toContain('first question');
    expect(view).toContain('outcome:success');
    expect(view).toContain('last detail');
    expect(view.split('\n')).toHaveLength(3);
    await writeFile(path, JSON.stringify(bad));
    expect(await readLedgerEntries(path, 1)).toContain('(empty)');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
