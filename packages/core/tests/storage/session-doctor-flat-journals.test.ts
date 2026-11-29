import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diagnoseSessions } from '../../src/storage/session-doctor.js';

/**
 * `diagnoseSessions()` promises to "walk every journal under sessionsDir".
 * Legacy/flat journals live beside the date shards, at the root — every other
 * collector (`collectSessionIds`, `collectShardKeys`'s `''` shard,
 * `SessionRecovery.collectTranscripts`) scans them — so the doctor must too,
 * or a damaged flat journal stays invisible to both the report and
 * `repairSessionSummaries`.
 */
describe('session doctor covers legacy root-level journals', () => {
  let root: string;

  /** A valid `session_start` plus one truncated line, so the journal is damaged. */
  const damaged = `${JSON.stringify({
    type: 'session_start',
    ts: '2026-01-01T00:00:00.000Z',
    id: 'x',
    model: 'unknown',
    provider: 'unknown',
  })}\n{"type":"llm_resp\n`;

  const write = (file: string, body = damaged): void => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-doctor-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('diagnoses a flat journal at the store root, not only sharded ones', async () => {
    write('2026-01-01/sess_sharded.jsonl');
    write('sess_legacy.jsonl');

    const report = await diagnoseSessions({ sessionsDir: root });
    const byId = new Map(report.sessions.map((session) => [session.id, session]));

    expect([...byId.keys()].sort()).toEqual(['2026-01-01/sess_sharded', 'sess_legacy']);
    expect(byId.get('sess_legacy')?.unparsableLines).toBeGreaterThan(0);
    expect(byId.get('2026-01-01/sess_sharded')?.unparsableLines).toBeGreaterThan(0);
  });

  it('still excludes store files and sidecars that sit at the root', async () => {
    write('sess_legacy.jsonl');
    // Store-level JSONLs and per-session sidecars share the root with transcripts.
    write('_index.jsonl', '{"id":"sess_legacy"}\n');
    write('_mailbox.jsonl', '{}\n');
    write('sess_legacy.replay.jsonl', '{}\n');
    write('sess_legacy.audit.jsonl', '{}\n');

    const report = await diagnoseSessions({ sessionsDir: root });

    expect(report.sessions.map((session) => session.id)).toEqual(['sess_legacy']);
  });
});
