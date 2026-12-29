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
const TOOL_ERROR = {
  ts: '2026-11-01T00:00:04.500Z',
  type: 'tool_result',
  id: 't1',
  isError: true,
};
const SNAPSHOT = {
  ts: '2026-11-01T00:00:05.500Z',
  type: 'file_snapshot',
  files: [{ path: 'src/a.ts' }, { path: 'src/b.ts' }],
};

describe('summarizeSessionFile incomplete journal events', () => {
  function summarize(events: unknown[]) {
    const id = 'incomplete';
    const file = transcript(id, [START, USER, RESPONSE, ...events]);
    return summarizeSessionFile({
      id,
      file,
      mtime: fs.statSync(file).mtime.toISOString(),
      secretScrubber: new DefaultSecretScrubber(),
    });
  }

  it('keeps valid events when a file snapshot lacks a file list', async () => {
    const summary = await summarize([{ ...SNAPSHOT, files: undefined }, SNAPSHOT]);
    expect(summary).toMatchObject({ title: 'do the thing', fileChangeCount: 2, tokenTotal: 160 });
  });

  it.each(['llm_response', 'enhance_usage'])(
    'counts available %s tokens when input is missing',
    async (type) => {
      const summary = await summarize([{ ...RESPONSE, type, usage: { output: 2, cacheRead: 3 } }]);
      expect(summary.tokenTotal).toBe(165);
    },
  );
});

describe('summarizeSessionFile compaction count', () => {
  it('counts compaction events, matching the catalog rebuild for one transcript', async () => {
    const id = 'sess_compaction_parity';
    const file = transcript(id, [
      START,
      USER,
      RESPONSE,
      ITERATION,
      TOOL,
      COMPACTION,
      TOOL_ERROR,
      SNAPSHOT,
    ]);
    const disk = await summarizeSessionFile({
      id,
      file,
      mtime: fs.statSync(file).mtime.toISOString(),
      secretScrubber: new DefaultSecretScrubber(),
    });
    const catalog = summarizeTranscriptFile(file, id);

    expect(disk.compactionCount).toBe(1);
    expect(disk.toolErrorCount).toBe(1);
    expect(disk.fileChangeCount).toBe(2);
    // The counters the two producers share must agree on the same bytes.
    expect(disk.messageCount).toBe(catalog.messageCount);
    expect(disk.iterationCount).toBe(catalog.iterationCount);
    expect(disk.toolCallCount).toBe(catalog.toolCallCount);
    expect(disk.tokenTotal).toBe(catalog.tokenTotal);
    expect(disk.compactionCount).toBe(catalog.compactionCount);
    expect(disk.toolErrorCount).toBe(catalog.toolErrorCount);
    expect(disk.fileChangeCount).toBe(catalog.fileChangeCount);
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
    const catalog = summarizeTranscriptFile(file, id);
    expect(disk.compactionCount).toBeUndefined();
    // The rebuild must use the same shared `count > 0 ? count : undefined`
    // shape: a raw 0 would disagree with the disk builder for the same bytes.
    expect(catalog.compactionCount).toBeUndefined();
  });
});
