import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Tool } from '@wrongstack/contracts/types';
import { ToolRegistry } from '@wrongstack/core/registry';
import { isSqliteAvailable, SqliteMemoryPort } from '@wrongstack/sage';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerCanonicalHostTools } from '../src/tool-registration.js';

let tempDir: string;
let store: SqliteMemoryPort;

beforeEach(async () => {
  if (!isSqliteAvailable()) {
    throw new Error('node:sqlite is required for this test (Node >= 22.5).');
  }
  tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wrongstack-runtime-sqlite-'));
  store = new SqliteMemoryPort({ projectRoot: tempDir });
  await store.initialize();
});

afterEach(async () => {
  try {
    store.close();
  } catch {
    // already closed
  }
  await new Promise((r) => setTimeout(r, 10));
  await fs.promises.rm(tempDir, { recursive: true, force: true });
});

describe('registerCanonicalHostTools with real SqliteMemoryPort', () => {
  it('reports only returned rows, scoped to the caller of each shared search tool', async () => {
    const registry = new ToolRegistry();
    const events = new EventBus();
    const accesses: unknown[] = [];
    events.onPattern('memory.access', (_, payload) => {
      accesses.push(payload);
    });
    registerCanonicalHostTools({
      registry,
      events,
      tier: 'minimal',
      memory: { enabled: true, store },
    });
    const visible = await store.rememberSage({
      text: 'Migration reversibility matters.',
      scope: 'project',
    });
    await store.rememberSage({
      text: 'Migration notes for another tab.',
      scope: 'session',
      ownerSessionId: 'other',
    });
    const run = (name: string, agentId: string, query = 'migration') => {
      const tool = registry.get(name);
      if (!tool) throw new Error(`Missing ${name}`);
      const ctx = {
        agentId,
        meta: agentId === 'leader' ? {} : { sessionId: 'parent', agentRole: 'reviewer' },
        eventSessionId: () => (agentId === 'leader' ? 'pinned' : 'journal'),
        session: { id: 'live' },
      } as Parameters<Tool['execute']>[1];
      return tool.execute({ query }, ctx, {
        signal: new AbortController().signal,
        toolUseId: name,
      });
    };
    expect(await run('memory_search', 'leader')).toMatchObject([{ id: visible.id }]);
    expect(await run('memory_search_explain', 'worker')).toMatchObject([
      { memory: { id: visible.id } },
    ]);
    expect(await run('search_memory', 'worker')).toMatchObject({
      results: [{ text: visible.text }],
    });
    expect(await run('memory_search', 'worker', 'absentxyz')).toEqual([]);
    const worker = { agentId: 'worker', agentRole: 'reviewer', sessionId: 'parent' };
    const hit = { memoryIds: [visible.id], resultCount: 1 };
    expect(accesses).toMatchObject([
      {
        ...hit,
        source: 'explicit_search',
        toolName: 'memory_search',
        toolCallId: 'memory_search',
        agentId: 'leader',
        sessionId: 'pinned',
      },
      { ...hit, ...worker, source: 'explicit_search', toolName: 'memory_search_explain' },
      { ...worker, toolName: 'search_memory', resultCount: 1, memoryIds: [] },
      { ...worker, toolName: 'memory_search', resultCount: 0, memoryIds: [] },
    ]);
    expect(JSON.stringify(accesses)).not.toMatch(/migration|absentxyz/i);
    const stored = await store.getSage(visible.id);
    expect(stored?.injectionCount).toBe(visible.injectionCount);
    expect(stored?.useCount).toBe(visible.useCount);
  });

  it('registers and executes the SAGE remember tool end-to-end', async () => {
    const registry = new ToolRegistry();
    const result = registerCanonicalHostTools({
      registry,
      tier: 'minimal',
      memory: { enabled: true, store },
    });

    // The SQLite store satisfies the Sage service contract directly, so the
    // canonical Sage `remember` tool should be registered.
    expect(result.memoryBackend).toBe('sage');
    const rememberTool = registry.get('remember');
    expect(rememberTool).toBeDefined();
    expect(rememberTool?.inputSchema.properties).toHaveProperty('type');

    const executed = await rememberTool?.execute(
      {
        text: 'Always verify migration reversibility.',
        type: 'convention',
        scope: 'project',
        priority: 'high',
      } as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(executed).toMatchObject({
      text: 'Always verify migration reversibility.',
      scope: 'project',
      kind: 'convention',
    });

    // Round-trip through the MemoryStore surface to prove the Sage tool wrote
    // the expected row.
    const list = await store.list('project-memory');
    expect(list.map((entry) => entry.text)).toContain('Always verify migration reversibility.');
    expect(list.find((entry) => entry.text.startsWith('Always verify'))?.type).toBe('convention');

    // The original failure mode (TypeError) cannot recur because registration
    // now recognizes the full Sage contract.
  });
});
