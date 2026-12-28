import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import type {
  SubagentRunContext,
  SubagentRunOutcome,
  TaskSpec,
} from '@wrongstack/contracts/types/multi-agent';
import { describe, expect, it, vi } from 'vitest';
import { createDelegateTool, hintForKind } from '../src/delegate-tool.js';
import { Director } from '../src/director.js';
import { FLEET_ROSTER } from '../src/fleet.js';
import {
  BOUNDARY,
  buildHost,
  buildLiveDirector,
  exec,
  TEST_SESSION_ID,
} from './delegate-tool-fixtures.js';

describe('createDelegateTool', () => {
  let director: Director;
  // ─────────────────────────────────────────────────────────────────
  // hintForKind coverage — all error kinds + the default retryable path
  // ─────────────────────────────────────────────────────────────────

  it('hintForKind tells the leader to route a spent quota elsewhere, not retry', () => {
    const hint = hintForKind('provider_quota', false, 3_600_000);
    expect(hint).toContain('Do not retry');
    expect(hint).toContain('omit provider "acp"');
  });

  it('hintForKind surfaces provider_rate_limit with backoff hint', () => {
    // Direct unit test — tests the function in isolation
    const hint = hintForKind('provider_rate_limit', true, 2000, undefined);
    expect(hint).toMatch(/rate.limit/i);
    expect(hint).toMatch(/2000ms|backoff/i);
  });

  it('hintForKind surfaces provider_5xx with retry hint', () => {
    const hint = hintForKind('provider_5xx', true, 3000, undefined);
    expect(hint).toMatch(/retry/i);
    expect(hint).toMatch(/3000ms|backoff|transient/i);
  });

  it('hintForKind surfaces provider_timeout hint', () => {
    const hint = hintForKind('provider_timeout', true, 0, undefined);
    expect(hint).toMatch(/timeout/i);
    expect(hint).toMatch(/network|retry/i);
  });

  it('hintForKind surfaces provider_auth hint (non-retryable)', () => {
    const hint = hintForKind('provider_auth', false, 0, undefined);
    expect(hint).toMatch(/cannot retry|credentials|API key/i);
  });

  it('hintForKind surfaces context_overflow hint', () => {
    const hint = hintForKind('context_overflow', false, 0, undefined);
    expect(hint).toMatch(/context|model limit|largerContext|split/i);
  });

  it('hintForKind surfaces budget_iterations hint with partial output', () => {
    const hint = hintForKind('budget_iterations', false, 0, { lastAssistantText: 'working on it' });
    expect(hint).toMatch(/budget|exhausted|maxIterations/i);
    expect(hint).toMatch(/partial output|working on it/i);
  });

  it('hintForKind surfaces budget_timeout hint', () => {
    const hint = hintForKind('budget_timeout', false, 0, undefined);
    expect(hint).toMatch(/wall.clock|timeoutMs|split/i);
  });

  it('hintForKind surfaces aborted_by_parent hint', () => {
    const hint = hintForKind('aborted_by_parent', false, 0, undefined);
    expect(hint).toMatch(/aborted|retryable|Ctrl/i);
  });

  it('hintForKind surfaces empty_response hint', () => {
    const hint = hintForKind('empty_response', false, 0, undefined);
    expect(hint).toMatch(/empty|no text|no tool calls|prompt|config/i);
  });

  it('hintForKind surfaces tool_failed hint with partial', () => {
    const hint = hintForKind('tool_failed', false, 0, { lastAssistantText: 'trying to fix' });
    expect(hint).toMatch(/tool.*failed|ok:false|retry/i);
    expect(hint).toMatch(/trying to fix|reasoning/i);
  });

  it('hintForKind surfaces bridge_failed hint', () => {
    const hint = hintForKind('bridge_failed', false, 0, undefined);
    expect(hint).toMatch(/bridge|transport|restart/i);
  });

  it('hintForKind default case returns retryable fallback', () => {
    const hint = hintForKind('unknown_kind', true, 0, undefined);
    expect(hint).toMatch(/retryable|try again/i);
  });

  it('hintForKind returns undefined for success path (no kind)', () => {
    expect(hintForKind(undefined, false, 0, undefined)).toBeUndefined();
  });

  // ─────────────────────────────────────────────────────────────────
  // readSubagentPartial — no directorRunId, scan sessionsRoot dirs
  // ─────────────────────────────────────────────────────────────────

  it('readSubagentPartial scans sessionsRoot subdirs when no directorRunId is set', async () => {
    const runner = vi.fn(
      () =>
        new Promise<SubagentRunOutcome>(() => {
          /* never resolves — forces timeout */
        }),
    );
    director = new Director({
      sessionId: TEST_SESSION_ID,
      config: {
        coordinatorId: 'scan-test',
        doneCondition: { type: 'all_tasks_done' },
        maxConcurrent: 1,
      },
      runner,
    });

    // Create a sessionsRoot with some subdirectories (run dirs)
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'delegate-scan-'));
    const runId = 'run-abc';
    const subagentDir = path.join(tmpRoot, runId);
    await fs.mkdir(subagentDir, { recursive: true });

    const jsonl = [
      JSON.stringify({
        type: 'llm_response',
        stopReason: 'end_turn',
        content: [{ type: 'text', text: 'scan result' }],
      }),
      JSON.stringify({ type: 'tool_use', name: 'read', id: 't1' }),
    ].join('\n');

    // Intercept spawn to write JSONL before timeout fires
    const origSpawn = director.spawn.bind(director);
    director.spawn = async (config, priceLookup) => {
      const id = await origSpawn(config, priceLookup);
      await fs.writeFile(path.join(subagentDir, `${id}.jsonl`), jsonl);
      return id;
    };

    const tool = createDelegateTool({
      host: buildHost(director),
      roster: FLEET_ROSTER,
      sessionsRoot: tmpRoot,
      // NO directorRunId — forces the scan path (lines 411-420)
    });

    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'scan', timeoutMs: 50, ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; partial?: { lastAssistantText?: string; events?: number } };

    expect(out.ok).toBe(false);
    expect(out.partial).toBeDefined();
    expect(out.partial?.lastAssistantText).toMatch(/scan result/);
    expect(out.partial?.events).toBeGreaterThan(0);

    await director.shutdown();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  // ─────────────────────────────────────────────────────────────────
  // delegate.started / delegate.completed lifecycle events
  // ─────────────────────────────────────────────────────────────────

  it('emits delegate.started before and delegate.completed after a successful delegation', async () => {
    director = buildLiveDirector();
    const hostBus = new EventBus();
    const started: Array<{ target: string; task: string; subagentId?: string }> = [];
    const completed: Array<{
      target: string;
      ok: boolean;
      status?: string;
      summary: string;
      iterations: number;
      toolCalls: number;
    }> = [];
    hostBus.on('delegate.started', (e) =>
      started.push({
        target: e.target,
        task: e.task,
        ...(e.subagentId === undefined ? {} : { subagentId: e.subagentId }),
      }),
    );
    hostBus.on('delegate.completed', (e) =>
      completed.push({
        target: e.target,
        ok: e.ok,
        ...(e.status === undefined ? {} : { status: e.status }),
        summary: e.summary,
        iterations: e.iterations,
        toolCalls: e.toolCalls,
      }),
    );

    const tool = createDelegateTool({
      host: buildHost(director),
      roster: FLEET_ROSTER,
      events: hostBus,
    });
    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'audit src/parser.ts', ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean };

    expect(out.ok).toBe(true);
    expect(started).toEqual([
      expect.objectContaining({
        target: 'bug-hunter',
        task: 'audit src/parser.ts',
        subagentId: expect.any(String),
      }),
    ]);
    expect(completed).toHaveLength(1);
    expect(completed[0]).toMatchObject({
      target: 'bug-hunter',
      ok: true,
      status: 'success',
      iterations: 1,
      toolCalls: 1,
    });
    expect(completed[0]!.summary).toMatch(/bug-hunter/);
  });

  // `subagent.done` has exactly one emitter in the whole repo — the delegate
  // tool — but three production subscribers: the agent run loop (which fills
  // `RunResult.delegateSummaries`), the bundled `agent-handoff` plugin, and the
  // webui collab mirror. It once had ZERO emitters, because each completion
  // branch raised only `delegate.completed`, and all three consumers were
  // silently dead. Assert the pairing so a new branch cannot drop it again.
  async function collectCompletionPair(
    dir: Director,
    input: Record<string, unknown>,
  ): Promise<{
    completed: Array<{ ok: boolean; summary: string }>;
    done: Array<{ ok: boolean; summary: string }>;
  }> {
    const hostBus = new EventBus();
    const completed: Array<{ ok: boolean; summary: string }> = [];
    const done: Array<{ ok: boolean; summary: string }> = [];
    hostBus.on('delegate.completed', (e) => completed.push({ ok: e.ok, summary: e.summary }));
    hostBus.on('subagent.done', (e) => done.push({ ok: e.ok, summary: e.summary }));
    const tool = createDelegateTool({
      host: buildHost(dir),
      roster: FLEET_ROSTER,
      events: hostBus,
    });
    await exec(tool, { role: 'bug-hunter', ...BOUNDARY, ...input }, null as never, {
      signal: new AbortController().signal,
    });
    return { completed, done };
  }

  it('emits subagent.done alongside delegate.completed when a delegation succeeds', async () => {
    director = buildLiveDirector();
    const { completed, done } = await collectCompletionPair(director, {
      task: 'audit src/parser.ts',
    });
    expect(completed).toHaveLength(1);
    expect(completed[0]!.ok).toBe(true);
    // Same verdict and same summary text on both names.
    expect(done).toEqual(completed);
  });

  it('emits subagent.done alongside delegate.completed on a failing outcome', async () => {
    const runner = vi.fn(
      () =>
        new Promise<SubagentRunOutcome>(() => {
          /* never resolves — the host await window expires instead */
        }),
    );
    director = new Director({
      sessionId: TEST_SESSION_ID,
      config: {
        coordinatorId: 'done-pairing-timeout-director',
        doneCondition: { type: 'all_tasks_done' },
        maxConcurrent: 1,
      },
      runner,
    });
    const { completed, done } = await collectCompletionPair(director, {
      task: 'wait forever',
      timeoutMs: 30,
    });
    expect(completed).toHaveLength(1);
    expect(completed[0]!.ok).toBe(false);
    expect(done).toEqual(completed);
    await director.shutdown();
  });

  it('uses the free-form name as the delegate.* target when no role is given', async () => {
    director = buildLiveDirector();
    const hostBus = new EventBus();
    const targets: string[] = [];
    hostBus.on('delegate.started', (e) => targets.push(e.target));
    const tool = createDelegateTool({ host: buildHost(director), events: hostBus });
    await exec(tool, { name: 'oneoff', task: 'do the thing', ...BOUNDARY }, null as never, {
      signal: new AbortController().signal,
    });
    expect(targets).toEqual(['oneoff']);
  });

  it('emits delegate.completed with host_timeout status on a timeout', async () => {
    const runner = vi.fn(
      () =>
        new Promise<SubagentRunOutcome>(() => {
          /* never resolves */
        }),
    );
    director = new Director({
      sessionId: TEST_SESSION_ID,
      config: {
        coordinatorId: 'timeout-event-director',
        doneCondition: { type: 'all_tasks_done' },
        maxConcurrent: 1,
      },
      runner,
    });
    const hostBus = new EventBus();
    const completed: Array<{ ok: boolean; status?: string }> = [];
    hostBus.on('delegate.completed', (e) =>
      completed.push({ ok: e.ok, ...(e.status === undefined ? {} : { status: e.status }) }),
    );
    const tool = createDelegateTool({
      host: buildHost(director),
      roster: FLEET_ROSTER,
      events: hostBus,
    });
    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'wait forever', timeoutMs: 30, ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean };
    expect(out.ok).toBe(false);
    expect(completed).toEqual([{ ok: false, status: 'host_timeout' }]);
    await director.shutdown();
  });

  // ─────────────────────────────────────────────────────────────────
  // Abort-signal handling — /interrupt & Esc must unblock the delegate
  // wait immediately and stop the spawned subagent (the heartbeat
  // re-arm would otherwise keep the wait alive as long as the subagent
  // keeps emitting events).
  // ─────────────────────────────────────────────────────────────────

  it('honors the executor abort signal: unblocks, reports aborted, and stops the subagent', async () => {
    let subagentSignal: AbortSignal | undefined;
    const runner = vi.fn(
      async (_task: TaskSpec, rctx: SubagentRunContext): Promise<SubagentRunOutcome> => {
        subagentSignal = rctx.signal;
        // Block until the coordinator aborts this subagent (terminate()).
        await new Promise<void>((resolve) => {
          rctx.signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return { result: 'stopped late', iterations: 1, toolCalls: 0 };
      },
    );
    director = new Director({
      sessionId: TEST_SESSION_ID,
      config: {
        coordinatorId: 'abort-director',
        doneCondition: { type: 'all_tasks_done' },
        maxConcurrent: 1,
      },
      runner,
    });
    const hostBus = new EventBus();
    const completed: Array<{ ok: boolean; status?: string }> = [];
    hostBus.on('delegate.completed', (e) =>
      completed.push({ ok: e.ok, ...(e.status === undefined ? {} : { status: e.status }) }),
    );
    const tool = createDelegateTool({
      host: buildHost(director),
      roster: FLEET_ROSTER,
      events: hostBus,
    });

    const ctrl = new AbortController();
    const pending = exec(
      tool,
      { role: 'bug-hunter', task: 'long-running work', ...BOUNDARY },
      null as never,
      { signal: ctrl.signal },
    ) as Promise<{ ok: boolean; stopReason?: string; error?: string }>;
    // Let spawn + assign land, then interrupt the leader.
    await expect.poll(() => runner.mock.calls.length).toBeGreaterThan(0);
    ctrl.abort('user interrupt (/interrupt)');
    const out = await pending;

    expect(out.ok).toBe(false);
    expect(out.stopReason).toBe('aborted');
    expect(out.error).toMatch(/interrupted/);
    // The delegate must terminate the spawned subagent, not orphan it.
    await expect.poll(() => subagentSignal?.aborted).toBe(true);
    expect(completed).toEqual([{ ok: false, status: 'aborted' }]);
    await director.shutdown();
  });

  it('returns aborted before spawning when the signal is already aborted', async () => {
    // host is intentionally promotion-refusing: if the pre-spawn abort check
    // is missing, the tool would return the promotion error instead.
    const tool = createDelegateTool({ host: buildHost(null) });
    const ctrl = new AbortController();
    ctrl.abort();
    const out = (await exec(tool, { name: 'worker', task: 'x' }, null as never, {
      signal: ctrl.signal,
    })) as { ok: boolean; stopReason?: string };
    expect(out.ok).toBe(false);
    expect(out.stopReason).toBe('aborted');
  });

  it('does not throw when no events bus is wired (best-effort emits)', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'no bus here', ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean };
    expect(out.ok).toBe(true);
  });

  it('readSubagentPartial gracefully skips unreadable sessionsRoot entries', async () => {
    // sessionsRoot exists but readdir fails (permissions) — should return undefined, not throw
    const runner = vi.fn(
      () =>
        new Promise<SubagentRunOutcome>(() => {
          /* never resolves */
        }),
    );
    director = new Director({
      sessionId: TEST_SESSION_ID,
      config: {
        coordinatorId: 'skip-test',
        doneCondition: { type: 'all_tasks_done' },
        maxConcurrent: 1,
      },
      runner,
    });
    const tool = createDelegateTool({
      host: buildHost(director),
      roster: FLEET_ROSTER,
      // Point to a path where readdir will fail: a file instead of a dir
      sessionsRoot: __filename, // It's a file, not a directory — readdir will throw
      // No directorRunId — tries to scan
    });
    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'x', timeoutMs: 50, ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; error?: string };
    // Should get a timeout error, not a crash from the readdir failure
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/did not finish|timeout/i);
    await director.shutdown();
  });
});
