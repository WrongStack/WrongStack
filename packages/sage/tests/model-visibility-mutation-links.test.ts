import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { Tool } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getSageService, SqliteMemoryPort } from '../src/memory-port.js';
import { formatMemoryHintsDetailed } from '../src/retrieval/format.js';
import { createSageTools } from '../src/tools/memory-tools.js';
import type { MemoryCandidate, Sage } from '../src/types.js';

/**
 * Remaining model-visibility gaps on the explicit SAGE tool surface:
 * mutation readbacks (remember/update/recover), review-candidate targeting,
 * linked supersession previews in file matches, and graph edges whose
 * endpoints touch a restricted memory. All must route through the shared
 * model-visibility policy — a `contextPolicy: 'never'` record is an absolute
 * model-context ban even when a caller addresses it by id.
 */
describe('model visibility for mutation readbacks, candidates, links, and graph edges', () => {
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

  const anchors = [{ type: 'file' as const, path: 'src/secrets/vault.ts' }];
  let visible: Sage;
  let banned: Sage;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'sage-tool-sanitize-'));
    store = new SqliteMemoryPort({ projectRoot: dir });
    await store.initialize();
    const service = getSageService(store);
    if (!service) throw new Error('SAGE service capability missing');
    tools = createSageTools(service);

    visible = await store.rememberSage({
      text: 'Public note about the vault loader entry point',
      kind: 'file_note',
      scope: 'project',
      anchors,
      importance: 0.9,
      confidence: 0.9,
    });
    const doomed = await store.rememberSage({
      text: 'Operator-only vault master credential rotation note',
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

  it('renders only unique eligible records and accounts for exactly those ids', () => {
    const hints = formatMemoryHintsDetailed([banned, visible, visible]);
    expect(hints.memoryIds).toEqual([visible.id]);
    expect(hints.text).not.toContain(banned.text);
    expect(hints.text.split(visible.text)).toHaveLength(2);
    expect(formatMemoryHintsDetailed([banned]).text).toBe('');
  });

  it('allows only an authorized, idempotent strengthening of a tombstone', async () => {
    await store.deleteSage(visible.id, 'ordinary', { force: true });
    const before = await store.getSage(visible.id);
    await expect(store.deleteSage(visible.id, 'deny', { neverInject: true })).rejects.toThrow(
      /force/,
    );
    const options = { force: true, neverInject: true };
    await store.deleteSage(visible.id, 'restrict', options);
    await store.deleteSage(visible.id, 'retry', options);
    await store.close();
    await store.initialize();
    expect(await store.getSage(visible.id)).toMatchObject({
      status: 'deleted',
      contextPolicy: 'never',
      revision: (before?.revision ?? 0) + 1,
    });
    expect((await store.recoverSage(visible.id, 'restore')).contextPolicy).toBe('never');
    expect(await store.searchSage('vault')).toEqual([]);
  });

  it('finds library records by id and anchor without lifting the status filter', async () => {
    expect((await store.listSagePage({ query: visible.id })).total).toBe(1);
    expect((await store.listSagePage({ query: 'src/secrets/vault.ts' })).total).toBe(2);
    await store.deleteSage(visible.id, 'ordinary', { force: true });
    expect((await store.listSagePage({ query: visible.id })).total).toBe(0);
  });

  it('matches escaped metadata literally and preserves totals beyond the last match', async () => {
    const saved = await store.rememberSage({
      text: 'Scheduling diagnostics',
      kind: 'fact',
      tags: ['literal"50%_tag'],
      sources: [{ type: 'file', path: 'hidden-evidence.md' }],
    });
    const page = await store.listSagePage({ query: 'literal"50%_tag' });
    expect(page.memories.map((memory) => memory.id)).toEqual([saved.id]);
    expect((await store.listSagePage({ query: 'hidden-evidence.md' })).total).toBe(0);
    const first = await store.listSagePage({ query: 'vault', limit: 1 });
    expect(first.nextCursor).toBeTruthy();
    const past = await store.listSagePage({
      query: first.memories[0]?.id,
      cursor: first.nextCursor ?? undefined,
    });
    expect(past).toMatchObject({ total: 1, memories: [], nextCursor: null });
  });

  afterEach(async () => {
    await store.close?.();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may still hold the sqlite handle; the temp dir is disposable.
    }
  });

  it('control: memory_update readback of a visible memory keeps its text', async () => {
    const updated = (await tool('memory_update').execute(
      { id: visible.id, tags: ['vault'] } as never,
      ctx,
      runOpts,
    )) as Sage;
    expect(updated.text).toBe(visible.text);
    expect(updated.tags).toContain('vault');
  });

  it('memory_update on a contextPolicy never record acks without exposing text', async () => {
    const updated = (await tool('memory_update').execute(
      { id: banned.id, tags: ['rotated'] } as never,
      ctx,
      runOpts,
    )) as Sage;
    expect(updated.id).toBe(banned.id);
    expect(updated.text).not.toContain('credential');
    expect(updated.text).not.toBe(banned.text);
    expect(updated.anchors).toHaveLength(0);
    expect(updated.tags).toHaveLength(0);
  });

  it('memory_recover of a neverInject tombstone acks without exposing text', async () => {
    const buried = await store.rememberSage({
      text: 'Hidden recovery passphrase fallback note',
      kind: 'fact',
      scope: 'project',
      anchors,
      importance: 0.5,
      confidence: 0.5,
    });
    await store.deleteSage(buried.id, 'test', { force: true, neverInject: true });
    const result = (await tool('memory_recover').execute(
      { id: buried.id, reason: 'test' } as never,
      ctx,
      runOpts,
    )) as { recovered: boolean; noop: boolean; memory: Sage };
    expect(result.recovered).toBe(true);
    expect(result.noop).toBe(false);
    expect(result.memory.text).not.toContain('passphrase');
    expect(result.memory.anchors).toHaveLength(0);
  });

  it('control: memory_recover of a plain tombstone keeps its text', async () => {
    const plain = await store.rememberSage({
      text: 'Plain recoverable note about vault loader',
      kind: 'fact',
      scope: 'project',
      anchors,
      importance: 0.5,
      confidence: 0.5,
    });
    await store.deleteSage(plain.id, 'test', { force: true });
    const result = (await tool('memory_recover').execute(
      { id: plain.id, reason: 'test' } as never,
      ctx,
      runOpts,
    )) as { memory: Sage };
    expect(result.memory.text).toBe(plain.text);
  });

  it('control: memory_remember readback keeps the caller-authored text', async () => {
    const saved = (await tool('remember').execute(
      { text: 'Fresh caller-authored vault note', kind: 'fact', scope: 'project' } as never,
      ctx,
      runOpts,
    )) as Sage;
    expect(saved.text).toBe('Fresh caller-authored vault note');
  });

  it('memory_candidates list hides candidates targeting a restricted memory', async () => {
    await tool('memory_candidates').execute(
      {
        action: 'propose',
        text: 'Review restricted memory: rotation note',
        memory_id: banned.id,
        reason: 'model_feedback:outdated',
      } as never,
      ctx,
      runOpts,
    );
    await tool('memory_candidates').execute(
      {
        action: 'propose',
        text: 'Review visible memory: loader entry',
        memory_id: visible.id,
        reason: 'model_feedback:outdated',
      } as never,
      ctx,
      runOpts,
    );
    const listed = (await tool('memory_candidates').execute(
      { action: 'list' } as never,
      ctx,
      runOpts,
    )) as MemoryCandidate[];
    const texts = listed.map((entry) => entry.text);
    expect(texts).toContain('Review visible memory: loader entry');
    expect(texts).not.toContain('Review restricted memory: rotation note');
  });

  it('memory_candidates resolve is blocked for a restricted target', async () => {
    await tool('memory_candidates').execute(
      {
        action: 'propose',
        text: 'Resolve restricted target',
        memory_id: banned.id,
        reason: 'model_feedback:outdated',
      } as never,
      ctx,
      runOpts,
    );
    const pending = (await tool('memory_candidates').execute(
      { action: 'list' } as never,
      ctx,
      runOpts,
    )) as MemoryCandidate[];
    expect(pending).toHaveLength(0);
    // The candidate still exists in the store but must not be resolvable
    // through the model-facing surface.
    const all = (
      (await tool('memory_candidates').execute(
        { action: 'list', include_resolved: true } as never,
        ctx,
        runOpts,
      )) as MemoryCandidate[]
    ).concat([] as MemoryCandidate[]);
    const candidateId = all[0]?.id ?? (await store.listCandidates(true))[0]?.id;
    expect(candidateId).toBeTruthy();
    await expect(
      tool('memory_candidates').execute(
        { action: 'resolve', candidate_id: candidateId, decision: 'delete' } as never,
        ctx,
        runOpts,
      ),
    ).rejects.toThrow(/not found or no longer pending/i);
  });

  it('memory_graph drops edges touching a restricted memory', async () => {
    await store.updateSage(visible.id, { contradicts: [banned.id] });
    const edges = (await tool('memory_graph').execute(
      { query: visible.id, depth: 2 } as never,
      ctx,
      runOpts,
    )) as Array<{ from: string; to: string }>;
    const touchesBanned = edges.some(
      (edge) => edge.from.includes(banned.id) || edge.to.includes(banned.id),
    );
    expect(touchesBanned).toBe(false);
    expect(edges.length).toBeGreaterThan(0);
  });

  it('memory_gather_batch relations drop edges touching a restricted memory', async () => {
    await store.updateSage(visible.id, { contradicts: [banned.id] });
    const page = (await tool('memory_gather_batch').execute(
      { statuses: ['active'], limit: 100 } as never,
      ctx,
      runOpts,
    )) as { memories: Sage[]; relations: Array<{ from: string; to: string }> };
    expect(page.memories.some((row) => row.id === visible.id)).toBe(true);
    expect(
      page.relations.some((edge) => edge.from.includes(banned.id) || edge.to.includes(banned.id)),
    ).toBe(false);
  });

  it('memory_for_file strips supersession links pointing at a restricted head and keeps counts truthful', async () => {
    const old = await store.rememberSage({
      text: 'Older visible vault note superseded by a restricted successor',
      kind: 'fact',
      scope: 'project',
      anchors,
      importance: 0.5,
      confidence: 0.5,
    });
    // Supersede the old note with the restricted successor.
    await store.updateSage(old.id, { status: 'superseded', supersededBy: banned.id });
    const result = (await tool('memory_for_file').execute(
      { path: 'src/secrets/vault.ts', showSuperseded: true } as never,
      ctx,
      runOpts,
    )) as {
      primaryMatches: Array<{ memory: Sage; supersededByActiveId?: string }>;
      totalCount: number;
      activeCount: number;
      supersededCount: number;
    };
    const oldMatch = result.primaryMatches.find((match) => match.memory.id === old.id);
    expect(oldMatch).toBeTruthy();
    expect(oldMatch?.supersededByActiveId).toBeUndefined();
    // The restricted successor itself never appears.
    expect(result.primaryMatches.some((match) => match.memory.id === banned.id)).toBe(false);
    // Counts describe the filtered buckets, not the raw store hits.
    const shown = result.primaryMatches.length;
    expect(result.totalCount).toBe(shown);
    const activeShown = result.primaryMatches.filter(
      (match) => match.memory.status === 'active',
    ).length;
    expect(result.activeCount).toBe(activeShown);
    const supersededShown = result.primaryMatches.filter(
      (match) => match.memory.status === 'superseded',
    ).length;
    expect(result.supersededCount).toBe(supersededShown);
  });

  it('control: memory_for_file keeps supersession links to a visible head', async () => {
    const old = await store.rememberSage({
      text: 'Older visible note with a visible successor',
      kind: 'fact',
      scope: 'project',
      anchors,
      importance: 0.5,
      confidence: 0.5,
    });
    const next = await store.rememberSage({
      text: 'Visible successor note about the vault loader',
      kind: 'fact',
      scope: 'project',
      anchors,
      importance: 0.5,
      confidence: 0.5,
    });
    await store.updateSage(old.id, { status: 'superseded', supersededBy: next.id });
    const result = (await tool('memory_for_file').execute(
      { path: 'src/secrets/vault.ts', showSuperseded: true } as never,
      ctx,
      runOpts,
    )) as { primaryMatches: Array<{ memory: Sage; supersededByActiveId?: string }> };
    const oldMatch = result.primaryMatches.find((match) => match.memory.id === old.id);
    expect(oldMatch?.supersededByActiveId).toBe(next.id);
  });
});
