import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DefaultSecretScrubber } from '../../src/security/secret-scrubber.js';
import { DefaultSessionStore } from '../../src/storage/session-store.js';
import { summarizeSessionEvents } from '../../src/storage/session-store/summary-builder.js';
import { readSessionSummaryHeader } from '../../src/storage/session-store/summary-header.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'worker-history-'));
});
afterEach(async () => rm(dir, { recursive: true, force: true }));
const ts = '2026-01-01T00:00:00Z';
const user = (content: string) => ({ role: 'user', content });
async function journal(rows: object[]) {
  await writeFile(
    join(dir, 'parent.jsonl'),
    rows.map((row) => JSON.stringify({ ts, ...row })).join('\n') + '\n',
  );
  return new DefaultSessionStore({ dir });
}

it.each([false, true])('keeps worker mutations for audit only (branch: %s)', async (branched) => {
  const child = user('worker only');
  const changes = [
    { type: 'message_appended', message: child },
    { type: 'message_updated', index: 0, message: child },
    { type: 'messages_dropped', count: 1 },
    { type: 'messages_replaced', messages: [child] },
    { type: 'context_snapshot', messages: [child] },
  ];
  const store = await journal([
    { type: 'message_appended', version: 1, agentId: 'leader', message: user('leader') },
    ...(branched
      ? [
          {
            type: 'branch_created',
            parentBranchId: 'main',
            newBranchId: 'fork',
            name: 'fork',
            forkSeq: 0,
          },
        ]
      : []),
    ...changes.map((change) => ({ ...change, version: 1, agentId: 'worker' })),
  ]);
  const data = await store.load('parent');
  expect(data.events.filter((e) => e.agentId === 'worker')).toHaveLength(changes.length);
  expect(data.messages.map((m) => m.content)).toEqual(['leader']);
});

it('keeps worker usage without projecting its conversation into the parent summary', async () => {
  const worker = { agentId: 'worker', model: 'child', provider: 'child-provider' };
  const store = await journal([
    { type: 'session_start', ...worker },
    { type: 'session_start', model: 'main', provider: 'p' },
    { type: 'user_input', content: 'original' },
    { type: 'message_appended', version: 1, agentId: 'worker', message: user('child prompt') },
    { type: 'llm_response', ...worker, usage: { input: 7, output: 3 }, content: [] },
    { type: 'session_end', ...worker, usage: { input: 7, output: 3 } },
  ]);
  const { events } = await store.load('parent');
  const header = await readSessionSummaryHeader(
    { id: 'parent', filePath: join(dir, 'parent.jsonl') },
    new DefaultSecretScrubber(),
  );
  expect(header?.model).toBe('main');
  const derived = await summarizeSessionEvents({ id: 'parent', events, mtime: ts });
  for (const summary of [derived, (await store.list())[0]]) {
    expect(summary).toMatchObject({
      model: 'main',
      provider: 'p',
      title: 'original',
      lastUserMessage: 'original',
      messageCount: 1,
      tokenTotal: 10,
    });
    expect(summary?.endedAt).toBeUndefined();
    expect(summary?.outcome).toBeUndefined();
  }
});

it('clears the previous end when the owner resumes without closing again', async () => {
  const store = await journal([
    { type: 'session_start', model: 'main', provider: 'p' },
    { type: 'session_end', usage: { input: 1, output: 1 } },
    { type: 'session_resumed', ts: '2026-01-02T00:00:00Z', model: 'main', provider: 'p' },
  ]);
  const { metadata, events } = await store.load('parent');
  const derived = await summarizeSessionEvents({ id: 'parent', events, mtime: ts });
  expect(metadata.startedAt).toBe(ts);
  expect(metadata.endedAt).toBeUndefined();
  expect(derived.endedAt).toBeUndefined();
  expect((await store.list())[0]?.endedAt).toBeUndefined();
});

it('restores the last deliberate leader route, not a transient fallback or worker selection', async () => {
  const route = (model: string, reason = 'user', agentId = 'leader') => ({
    type: 'model_switched',
    to: { model, providerId: `p-${model}` },
    reason,
    agentId,
  });
  const store = await journal([
    { type: 'session_start', provider: 'p', model: 'initial' },
    route('one'),
    route('two'),
    route('temp', 'fallback'),
    route('worker', 'user', 'worker'),
  ]);
  expect((await store.load('parent')).metadata).toMatchObject({ provider: 'p-two', model: 'two' });
});
