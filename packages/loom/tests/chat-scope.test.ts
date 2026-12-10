import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { chatScope, inChatScope, LEGACY_WEBUI_CHAT_DETAIL } from '../src/chat/scope.js';
import type { RunMeta } from '../src/journal/events.js';
import { RunStore } from '../src/journal/run-store.js';

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const meta = (runId: string, detail: string | undefined): RunMeta =>
  ({
    runId,
    pipelineId: 'p',
    pipelineRef: null,
    revision: 'r',
    pipelineText: '',
    tier: 'user',
    projectRoot: '',
    inputs: {},
    trigger: detail === undefined ? { kind: 'manual' } : { kind: 'manual', detail },
    status: 'running',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:01.000Z',
  }) as RunMeta;

describe('Loom chat scope', () => {
  it('stamps one conversation scope for every surface', () => {
    expect(chatScope('2026-12-10/s1')).toBe('chat:2026-12-10/s1');
    expect(chatScope(undefined)).toBe('chat:unknown');
  });

  it('matches only runs of this conversation, with the legacy detail only when named', () => {
    const scope = chatScope('s1');
    expect(inChatScope(meta('lr_a', scope), scope)).toBe(true);
    expect(inChatScope(meta('lr_b', chatScope('s2')), scope)).toBe(false);
    // Legacy browser runs stay out unless the chat record names them.
    expect(inChatScope(meta('lr_c', LEGACY_WEBUI_CHAT_DETAIL), scope)).toBe(false);
    expect(inChatScope(meta('lr_c', LEGACY_WEBUI_CHAT_DETAIL), scope, new Set(['lr_c']))).toBe(
      true,
    );
    // An unnamed run is never in scope.
    expect(inChatScope(meta('lr_d', undefined), scope)).toBe(false);
  });

  it('reads the pending approval with the journal seq a stale answer is fenced against', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'loom-scope-'));
    roots.push(root);
    const store = new RunStore(root);
    const request = {
      node: 'gate',
      attempt: 1,
      message: 'Ship?',
      options: ['go', 'stop'],
    };
    const run = meta('lr_20261210100000_abcdef', 'chat:s1');
    await store.create(run);
    await store.append(run.runId, { type: 'approval.requested', request, at: '', seq: 7 } as never);
    const waiting = { ...run, status: 'waiting' } as RunMeta;
    const pending = await pendingOf(store, waiting);
    expect(pending?.seq).toBeGreaterThan(0);
    expect(pending?.request.options).toEqual(['go', 'stop']);
    // A resolved approval is no longer pending.
    await store.append(run.runId, {
      type: 'approval.resolved',
      node: 'gate',
      attempt: 1,
      choice: 'go',
      by: 'test',
      at: '',
      seq: 0,
    });
    expect(await pendingOf(store, waiting)).toBeNull();
  });
});

async function pendingOf(store: RunStore, meta: RunMeta) {
  const { pendingChatApproval } = await import('../src/chat/scope.js');
  return pendingChatApproval(store, meta);
}
