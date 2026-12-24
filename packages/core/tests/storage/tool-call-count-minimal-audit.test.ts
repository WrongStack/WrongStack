import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SessionEvent } from '@wrongstack/contracts/types/session';
import { afterEach, describe, expect, it } from 'vitest';
import { summarizeTranscriptFile } from '../../src/session-catalog/store-rebuild.js';
import { summarizeSessionEvents } from '../../src/storage/session-store/summary-builder.js';
import { SessionSummaryTracker } from '../../src/storage/session-summary-tracker.js';

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

const ts = '2026-12-24T00:00:00.000Z';
const usage = { input: 1, output: 1 };
const call = (id: string, name: string) => ({ type: 'tool_use' as const, id, name, input: {} });

/** The same two calls, plus one that never ran, with and without audit detail. */
function journal(level: 'minimal' | 'full'): SessionEvent[] {
  const started = (id: string, name: string): SessionEvent[] =>
    level === 'full' ? [{ type: 'tool_call_start', ts, id, name, input: {} }] : [];
  return [
    { type: 'session_start', ts, id: 's', model: 'm', provider: 'p' },
    {
      type: 'llm_response',
      ts,
      content: [call('1', 'read'), call('2', 'edit'), call('3', 'bash')],
      stopReason: 'tool_use',
      usage,
    },
    ...started('1', 'read'),
    { type: 'tool_result', ts, id: '1', content: 'x', isError: false },
    ...started('2', 'edit'),
    { type: 'tool_result', ts, id: '2', content: 'no', isError: true },
  ] as SessionEvent[];
}

describe.each(['minimal', 'full'] as const)('tool calls of a %s journal (F3304)', (level) => {
  const events = journal(level);
  const breakdown = { read: 1, edit: 1 };

  it('are counted live', () => {
    const tracker = new SessionSummaryTracker({
      id: 's',
      startedAt: ts,
      meta: { id: 's', model: 'm', provider: 'p' } as never,
    });
    for (const event of events) tracker.observe(event);
    expect(tracker.snapshot()).toMatchObject({ toolCallCount: 2, toolBreakdown: breakdown });
  });

  it('are counted when a summary is rebuilt', async () => {
    expect(await summarizeSessionEvents({ id: 's', events, mtime: ts })).toMatchObject({
      toolCallCount: 2,
      toolBreakdown: breakdown,
    });
  });

  it('are counted when the catalog is rebuilt', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tool-count-'));
    dirs.push(dir);
    const file = path.join(dir, 's.jsonl');
    await fs.writeFile(file, events.map((event) => JSON.stringify(event)).join('\n'));
    expect(summarizeTranscriptFile(file, 's')).toMatchObject({ toolCallCount: 2 });
  });
});
