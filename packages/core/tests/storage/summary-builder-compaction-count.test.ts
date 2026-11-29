import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DefaultSecretScrubber } from '../../src/security/secret-scrubber.js';
import { summarizeTranscriptFile } from '../../src/session-catalog/store-rebuild.js';
import { summarizeSessionFile } from '../../src/storage/session-store/summary-builder.js';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function transcript(id: string, events: unknown[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'summary-compaction-'));
  dirs.push(dir);
  const file = path.join(dir, `${id}.jsonl`);
  fs.writeFileSync(file, `${events.map((e) => JSON.stringify(e)).join('\n')}\n`);
  return file;
}

const START = { ts: '2026-11-01T00:00:00.000Z', type: 'session_start', model: 'm', provider: 'p' };
const USER = { ts: '2026-11-01T00:00:01.000Z', type: 'user_input', content: 'do the thing' };
const RESPONSE = {
  ts: '2026-11-01T00:00:02.000Z',
  type: 'llm_response',
  model: 'm',
  provider: 'p',
  usage: { input: 100, output: 20, cacheRead: 30, cacheWrite: 10 },
};
const ITERATION = { ts: '2026-11-01T00:00:03.000Z', type: 'in_flight_start', iteration: 1 };
const TOOL = { ts: '2026-11-01T00:00:04.000Z', type: 'tool_call_start', name: 'read', id: 't1' };
const COMPACTION = { ts: '2026-11-01T00:00:05.000Z', type: 'compaction', level: 'soft' };

describe('summarizeSessionFile compaction count', () => {
  it('counts compaction events, matching the catalog rebuild for one transcript', async () => {
    const id = 'sess_compaction_parity';
    const file = transcript(id, [START, USER, RESPONSE, ITERATION, TOOL, COMPACTION]);
    const disk = await summarizeSessionFile({
      id,
      file,
      mtime: fs.statSync(file).mtime.toISOString(),
      secretScrubber: new DefaultSecretScrubber(),
    });
    const catalog = summarizeTranscriptFile(file, id);

    expect(disk.compactionCount).toBe(1);
    // The counters the two producers share must agree on the same bytes.
    expect(disk.messageCount).toBe(catalog.messageCount);
    expect(disk.iterationCount).toBe(catalog.iterationCount);
    expect(disk.toolCallCount).toBe(catalog.toolCallCount);
    expect(disk.tokenTotal).toBe(catalog.tokenTotal);
    expect(disk.compactionCount).toBe(catalog.compactionCount);
  });

  it('omits the field when the session never compacted', async () => {
    const id = 'sess_no_compaction';
    const file = transcript(id, [START, USER, RESPONSE]);
    const disk = await summarizeSessionFile({
      id,
      file,
      mtime: fs.statSync(file).mtime.toISOString(),
      secretScrubber: new DefaultSecretScrubber(),
    });
    expect(disk.compactionCount).toBeUndefined();
  });
});
