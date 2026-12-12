import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DefaultSessionStore } from '../../src/storage/session-store.js';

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
