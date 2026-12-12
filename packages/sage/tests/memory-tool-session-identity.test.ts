import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getSageService, SqliteMemoryPort } from '../src/memory-port.js';
import { createSageTools } from '../src/tools/memory-tools.js';
import type { Sage } from '../src/types.js';

/**
 * Session-scoped ownership in the memory tools must resolve from the
 * canonical run-pinned event identity (`ctx.eventSessionId()`), not from the
 * live `ctx.session.id` the worker journal currently points at.
 *
 * The WebUI can swap `ctx.session` (session.new / resume) while a slow run is
 * still in flight — that is exactly why `eventSessionId()` exists. A tool
 * surface that reads the live id instead stamps ownership (ownerSessionId,
 * sources[].sessionId) with whatever session the journal shows at that
 * instant, so the run can no longer read back what it just wrote and the
 * mutate guard locks the true owner out. The same resolution must stay
 * `undefined` for contexts with no session (fail-closed) and keep falling
 * back to `session.id` for contexts that do not implement the method.
 */
describe('memory tool session identity resolution', () => {
  let dir: string;
  let store: SqliteMemoryPort;
  let tools: ReturnType<typeof createSageTools>;

  /**
   * The swap state eventSessionId() exists for: a run pinned to one session
   * while ctx.session already shows a different (live) one. Both ids differ,
   * so any resolution that trusts the live journal id is exposed.
   */
  type ToolContext = Parameters<ReturnType<typeof tool>['execute']>[1];
  const ctxFor = (eventSessionId?: string, sessionId?: string, owner?: string) => {
    const ctx: {
      meta: ToolContext['meta'];
      session?: Pick<ToolContext['session'], 'id'>;
      eventSessionId?: ToolContext['eventSessionId'];
    } = { meta: owner ? { sessionId: owner } : {} };
    if (sessionId !== undefined) ctx.session = { id: sessionId };
    if (eventSessionId !== undefined) ctx.eventSessionId = () => eventSessionId;
    return ctx as ToolContext;
  };
  const runOpts = { signal: new AbortController().signal };

  const tool = (name: string) => {
    const found = tools.find((entry) => entry.name === name);
    if (!found) throw new Error(`tool ${name} not registered`);
    return found;
  };

  const anchors = [{ type: 'file' as const, path: 'src/auth/index.ts' }];
  const rememberInput = {
    text: 'Run pinned session note about the auth rollout',
    kind: 'fact' as const,
    scope: 'session' as const,
    anchors,
    importance: 0.9,
    confidence: 0.9,
  };
  const projectInput = {
    text: 'Project note about the auth rollout entry point',
    kind: 'file_note' as const,
    scope: 'project' as const,
    anchors,
    importance: 0.9,
    confidence: 0.9,
  };
  /** Written by the run pinned to RUN_A while the journal showed LIVE_A. */
  const RUN_A = 'run-a';
  const LIVE_A = 'live-a';
  const LIVE_B = 'live-b';
  const RUN_B = 'run-b';
  let s1: Sage;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'sage-tool-session-identity-'));
    store = new SqliteMemoryPort({ projectRoot: dir });
    await store.initialize();
    const service = getSageService(store);
    if (!service) throw new Error('SAGE service capability missing');
    tools = createSageTools(service);

    await tool('remember').execute({ ...projectInput }, ctxFor(RUN_A, LIVE_A), runOpts);
    s1 = (await tool('remember').execute(
      { ...rememberInput },
      ctxFor(RUN_A, LIVE_A),
      runOpts,
    )) as Sage;
  });

  afterEach(async () => {
    await store.close?.();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may still hold the sqlite handle; the temp dir is disposable.
    }
  });

  const searchIds = async (ctx: ToolContext): Promise<Set<string>> => {
    const hits = (await tool('memory_search').execute(
      { query: 'auth rollout', limit: 50 },
      ctx,
      runOpts,
    )) as Sage[];
    return new Set(hits.map((hit) => hit.id));
  };

  it('preserves search results and cancellation when the access sink throws', async () => {
    const service = getSageService(store);
    if (!service) throw new Error('SAGE service capability missing');
    const attempts: string[] = [];
    tools = createSageTools(service, {
      emit(event) {
        attempts.push(event);
        throw new Error('offline');
      },
    });
    const worker = ctxFor('journal', 'journal', RUN_A);
    expect((await searchIds(worker)).has(s1.id)).toBe(true);
    const controller = new AbortController();
    controller.abort(new Error('cancelled'));
    await expect(
      tool('memory_search').execute({ query: 'auth rollout' }, worker, {
        signal: controller.signal,
      }),
    ).rejects.toThrow('cancelled');
    expect(attempts).toEqual(['memory.access']);
  });

  it('shares a worker write with the owning tab, not the private journal', async () => {
    const worker = ctxFor('journal', 'journal', RUN_A);
    const note = (await tool('remember').execute(
      { ...rememberInput, text: 'Worker decision for auth rollout sessions' },
      worker,
      runOpts,
    )) as Sage;
    expect(note.ownerSessionId).toBe(RUN_A);
    expect((await searchIds(ctxFor(RUN_A, RUN_A))).has(note.id)).toBe(true);
    expect((await searchIds(ctxFor('journal', 'journal'))).has(note.id)).toBe(false);
    expect((await searchIds(worker)).has(s1.id)).toBe(true);
  });

  it('stamps remember ownership and provenance with the run-pinned event session', async () => {
    expect(s1.scope).toBe('session');
    expect(s1.ownerSessionId).toBe(RUN_A);
    expect(s1.sources?.[0]?.sessionId).toBe(RUN_A);
  });

  it('round-trips: the same run reads back its memory even after the live session swapped', async () => {
    // Write happened under (event RUN_A, live LIVE_A); the read happens once
    // the journal shows LIVE_B. Only the event identity is stable across it.
    const asSameRun = await searchIds(ctxFor(RUN_A, LIVE_B));
    expect(asSameRun.has(s1.id)).toBe(true);
    expect(asSameRun.has(projectInput.text)).toBe(false);
    const asProject = (await tool('memory_search').execute(
      { query: 'entry point', limit: 50 },
      ctxFor(RUN_A, LIVE_B),
      runOpts,
    )) as Sage[];
    expect(asProject.some((hit) => hit.scope === 'project')).toBe(true);
  });

  it('lets the owning run mutate its memory even after the live session swapped', async () => {
    const updated = (await tool('memory_update').execute(
      { id: s1.id, importance: 0.4 },
      ctxFor(RUN_A, LIVE_B),
      runOpts,
    )) as Sage;
    expect(updated.importance).toBe(0.4);
  });

  it('keeps a distinct session from reading the record', async () => {
    const asOther = await searchIds(ctxFor(RUN_B, RUN_B));
    expect(asOther.has(s1.id)).toBe(false);
  });

  it('keeps a distinct session from mutating the record', async () => {
    await expect(
      tool('memory_update').execute({ id: s1.id, importance: 0.1 }, ctxFor(RUN_B, RUN_B), runOpts),
    ).rejects.toThrow(/owned by another session/);
  });

  it('keeps no-session callers fail-closed on both surfaces', async () => {
    const anonymous = await searchIds(ctxFor(undefined, undefined));
    expect(anonymous.has(s1.id)).toBe(false);
    await expect(
      tool('remember').execute({ ...rememberInput }, ctxFor(undefined, undefined), runOpts),
    ).rejects.toThrow(/ownerSessionId/);
  });

  it('keeps resolving from session.id when the context implements no eventSessionId', async () => {
    const legacy = (await tool('remember').execute(
      { ...rememberInput, text: 'Legacy session note about the auth rollout' },
      ctxFor(undefined, 'legacy-a'),
      runOpts,
    )) as Sage;
    expect(legacy.ownerSessionId).toBe('legacy-a');
    const hits = (await tool('memory_search').execute(
      { query: 'Legacy session note', limit: 50 },
      ctxFor(undefined, 'legacy-a'),
      runOpts,
    )) as Sage[];
    expect(hits.some((hit) => hit.id === legacy.id)).toBe(true);
  });

  it('keeps an explicit ownerSessionId argument winning over ambient identity', async () => {
    const explicit = (await tool('remember').execute(
      { ...rememberInput, text: 'Explicitly owned note', ownerSessionId: 'leader-explicit' },
      ctxFor(RUN_A, LIVE_B),
      runOpts,
    )) as Sage;
    expect(explicit.ownerSessionId).toBe('leader-explicit');
  });
});
