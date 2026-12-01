import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { Tool } from '@wrongstack/contracts/types';
import { relatedMemoryTool, searchMemoryTool } from '@wrongstack/tools/memory';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getSageService, SqliteMemoryPort } from '../src/memory-port.js';
import { createSageTools } from '../src/tools/memory-tools.js';
import type { Sage } from '../src/types.js';

/**
 * `contextPolicy: 'never'` is an absolute model-context ban, but the explicit
 * agent tools skipped it whenever the caller pinned `includeStatuses` (the
 * SQL `never` clause only fires for the automatic-context call shape). A
 * `neverInject`-deleted then recovered record came back ACTIVE with
 * `contextPolicy: 'never'` and every explicit read tool surfaced it to the
 * model. The tool boundary must apply the shared model-visibility policy;
 * trusted UI/admin read routes bypass it by design.
 */
describe('model visibility across the explicit memory tool surface', () => {
  let dir: string;
  let store: SqliteMemoryPort;
  let tools: ReturnType<typeof createSageTools>;

  const ctx = { session: undefined, meta: {} } as never;
  const runOpts = { signal: new AbortController().signal } as never;

  const tool = (name: string): Tool<never, never> => {
    const found = tools.find((entry) => entry.name === name);
    if (!found) throw new Error(`tool ${name} not registered`);
    return found as Tool<never, never>;
  };

  const anchors = [{ type: 'file' as const, path: 'src/auth/index.ts' }];
  let visible: Sage;
  let banned: Sage;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'sage-model-visibility-'));
    store = new SqliteMemoryPort({ projectRoot: dir });
    await store.initialize();
    const service = getSageService(store);
    if (!service) throw new Error('SAGE service capability missing');
    tools = createSageTools(service);

    visible = await store.rememberSage({
      text: 'Project note about the auth rollout entry point',
      kind: 'file_note',
      scope: 'project',
      anchors,
      importance: 0.9,
      confidence: 0.9,
    });
    const doomed = await store.rememberSage({
      text: 'Operator-only note about the auth rollout credentials',
      kind: 'fact',
      scope: 'project',
      anchors,
      importance: 0.9,
      confidence: 0.9,
    });
    // neverInject delete → recover yields an ACTIVE record with
    // `contextPolicy: 'never'` (recovery preserves the ban).
    await store.deleteSage(doomed.id, 'test', { force: true, neverInject: true });
    banned = await store.recoverSage(doomed.id, 'test');
    expect(banned.status).toBe('active');
    expect(banned.contextPolicy).toBe('never');
  });

  afterEach(async () => {
    await store.close?.();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may still hold the sqlite handle; the temp dir is disposable.
    }
  });

  it('memory_search drops contextPolicy never records', async () => {
    const rows = (await tool('memory_search').execute(
      { query: 'auth rollout', limit: 50 } as never,
      ctx,
      runOpts,
    )) as Sage[];
    const ids = rows.map((row) => row.id);
    expect(ids).toContain(visible.id);
    expect(ids).not.toContain(banned.id);
  });

  it('memory_search_explain drops contextPolicy never records', async () => {
    const rows = (await tool('memory_search_explain').execute(
      { query: 'auth rollout', limit: 50 } as never,
      ctx,
      runOpts,
    )) as Array<{ memory: Sage }>;
    const ids = rows.map((row) => row.memory.id);
    expect(ids).toContain(visible.id);
    expect(ids).not.toContain(banned.id);
  });

  it('memory_for_path drops contextPolicy never records', async () => {
    const rows = (await tool('memory_for_path').execute(
      { path: 'src/auth/index.ts', limit: 50 } as never,
      ctx,
      runOpts,
    )) as Sage[];
    const ids = rows.map((row) => row.id);
    expect(ids).toContain(visible.id);
    expect(ids).not.toContain(banned.id);
  });

  it('memory_for_file drops contextPolicy never records from every bucket', async () => {
    const result = (await tool('memory_for_file').execute(
      { path: 'src/auth/index.ts', limit: 50, showSuperseded: true, showDeleted: false } as never,
      ctx,
      runOpts,
    )) as {
      primaryMatches: Array<{ memory: Sage }>;
      symbolMatches: Array<{ memory: Sage }>;
      relatedMatches: Array<{ memory: Sage }>;
    };
    for (const bucket of [result.primaryMatches, result.symbolMatches, result.relatedMatches]) {
      const ids = bucket.map((match) => match.memory.id);
      expect(ids).not.toContain(banned.id);
    }
    expect(
      [...result.primaryMatches, ...result.symbolMatches, ...result.relatedMatches].some(
        (match) => match.memory.id === visible.id,
      ),
    ).toBe(true);
  });

  it('memory_gather_batch drops contextPolicy never records while keeping paging metadata', async () => {
    const page = (await tool('memory_gather_batch').execute(
      { statuses: ['active'], limit: 100, includeRelations: false } as never,
      ctx,
      runOpts,
    )) as { memories: Sage[]; total: number };
    const ids = page.memories.map((row) => row.id);
    expect(ids).toContain(visible.id);
    expect(ids).not.toContain(banned.id);
    // Pagination metadata stays truthful about the store, not the filter.
    expect(page.total).toBeGreaterThanOrEqual(page.memories.length);
  });

  it('memory_for_file with showDeleted still exposes plain tombstones for recovery', async () => {
    const plain = await store.rememberSage({
      text: 'Plain recoverable tombstone note about auth',
      kind: 'fact',
      scope: 'project',
      anchors,
      importance: 0.5,
      confidence: 0.5,
    });
    // Delete WITHOUT neverInject: the tombstone keeps no contextPolicy ban,
    // so the Show-recoverable flow must keep working.
    await store.deleteSage(plain.id, 'test', { force: true });
    const result = (await tool('memory_for_file').execute(
      { path: 'src/auth/index.ts', limit: 50, showDeleted: true } as never,
      ctx,
      runOpts,
    )) as { primaryMatches: Array<{ memory: Sage }> };
    const ids = result.primaryMatches.map((match) => match.memory.id);
    expect(ids).toContain(plain.id);
    expect(ids).not.toContain(banned.id);
  });

  // The backend-stable compatibility aliases (`search_memory` /
  // `find_related_memories`, registered over the SAGE-backed MemoryPort by
  // runtime tool-registration) must never bypass the model-visibility ban.
  describe('SAGE-backed compatibility aliases', () => {
    const aliasTool = (
      factory: typeof searchMemoryTool | typeof relatedMemoryTool,
    ): Tool<never, never> => factory(store) as Tool<never, never>;

    it('search_memory drops contextPolicy never records', async () => {
      const result = (await aliasTool(searchMemoryTool).execute(
        { query: 'auth rollout', limit: 50 } as never,
        ctx,
        runOpts,
      )) as { results: Array<{ text: string }> };
      const texts = result.results.map((row) => row.text);
      expect(texts).toContain(visible.text);
      expect(texts).not.toContain(banned.text);
    });

    it('find_related_memories drops contextPolicy never records', async () => {
      const result = (await aliasTool(relatedMemoryTool).execute(
        { text: 'auth rollout', limit: 50 } as never,
        ctx,
        runOpts,
      )) as { results: Array<{ text: string }> };
      const texts = result.results.map((row) => row.text);
      expect(texts).toContain(visible.text);
      expect(texts).not.toContain(banned.text);
    });
  });
});
