import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  collectSessionFiles,
  collectSessionIds,
} from '../../src/storage/session-store/directory-session-files.js';

/**
 * The store keeps its own bookkeeping beside the date shards: `_cas` (checkpoint
 * blobs/manifests) and `_trash` (deletion staging written by
 * `executeDeleteSession` as `_trash/<leaseId>/<index>-<basename>`). Neither is a
 * shard — `session-doctor.ts` states the rule and `store-rebuild.ts` skips both
 * explicitly — so the store's collectors must not turn them into session ids.
 */
describe('session directory scan skips store bookkeeping directories', () => {
  let root: string;

  const write = (file: string): void => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, '{"type":"session_start"}\n');
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-scan-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('ignores a staged deletion copy under `_trash` and a manifest under `_cas`', async () => {
    write('2026-01-01/sess_a.jsonl');
    // Exactly how executeDeleteSession stages an artifact before the row is
    // removed; the staging tree is only best-effort removed afterwards.
    write('_trash/lease-1/0-sess_a.jsonl');
    write('_cas/manifests/abcd.jsonl');

    await expect(collectSessionIds(root)).resolves.toEqual(['2026-01-01/sess_a']);
    await expect(collectSessionFiles(root)).resolves.toEqual([
      { id: '2026-01-01/sess_a', filePath: path.join(root, '2026-01-01', 'sess_a.jsonl') },
    ]);
  });

  it('still collects date-sharded sessions and still excludes sidecars', async () => {
    write('2026-01-01/sess_a.jsonl');
    write('2026-01-02/sess_b.jsonl');
    write('2026-01-01/sess_a.replay.jsonl');

    const ids = (await collectSessionIds(root)).sort();
    expect(ids).toEqual(['2026-01-01/sess_a', '2026-01-02/sess_b']);
  });
});
