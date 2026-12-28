import { EventBus } from '@wrongstack/contracts/kernel/events';
import { describe, expect, it, vi } from 'vitest';
import { createDelegateTool, hintForKind } from '../src/delegate-tool.js';
import type { Director } from '../src/director.js';
import { FLEET_ROSTER } from '../src/fleet.js';
import {
  BOUNDARY,
  buildHost,
  buildLiveDirector,
  exec,
  fakeDirector,
} from './delegate-tool-fixtures.js';

describe('createDelegateTool', () => {
  let director: Director;
  // ── Edge coverage: role overrides, timer internals, error paths ──────

  describe('createDelegateTool — edge coverage', () => {
    it('applies every role-path override to the spawned config', async () => {
      director = buildLiveDirector();
      const captured: Array<Record<string, unknown>> = [];
      const origSpawn = director.spawn.bind(director);
      director.spawn = (async (cfg: Record<string, unknown>, price?: unknown) => {
        captured.push(cfg);
        return origSpawn(cfg as never, price as never);
      }) as never;
      const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
      await exec(
        tool,
        {
          role: 'bug-hunter',
          task: 'x',
          ...BOUNDARY,
          systemPromptOverride: 'extra',
          provider: 'openai',
          model: 'gpt-x',
          maxIterations: 99,
          maxToolCalls: 88,
          idleTimeoutMs: 7_000,
          maxTokens: 6_000,
          maxCostUsd: 0.5,
        },
        null as never,
        { signal: new AbortController().signal },
      );
      const cfg = captured[0]!;
      // The caller's `systemPromptOverride` is preserved verbatim AND the
      // delegate launch-mode preface is prepended. Layering order matters:
      // the preface must come first so the caller's per-spawn guidance
      // remains the "last word" on conflict (matching the
      // director-prompts.ts layering — override composes last and wins).
      const override = String(cfg.systemPromptOverride ?? '');
      expect(override).toContain('Launch-mode guidance (delegate):');
      expect(override).toContain('extra');
      expect(override.indexOf('extra')).toBeGreaterThan(
        override.indexOf('Launch-mode guidance (delegate):'),
      );
      expect(cfg.provider).toBe('openai');
      expect(cfg.model).toBe('gpt-x');
      expect(cfg.maxIterations).toBe(99);
      expect(cfg.maxToolCalls).toBe(88);
      expect(cfg.idleTimeoutMs).toBe(7_000);
      expect(cfg.maxTokens).toBe(6_000);
      expect(cfg.maxCostUsd).toBe(0.5);
    });

    it('preserves a roster-supplied systemPromptOverride instead of clobbering it', async () => {
      // Regression test: a custom roster role that ships its own
      // `systemPromptOverride` must not be overwritten by the delegate
      // launch-mode preface wiring. Layering order is
      // `[preface] + [roster override] + [caller override if distinct]`.
      director = buildLiveDirector();
      const captured: Array<Record<string, unknown>> = [];
      const origSpawn = director.spawn.bind(director);
      director.spawn = (async (cfg: Record<string, unknown>, price?: unknown) => {
        captured.push(cfg);
        return origSpawn(cfg as never, price as never);
      }) as never;
      const rosterWithOverride = {
        ...FLEET_ROSTER,
        'custom-with-override': {
          ...FLEET_ROSTER['bug-hunter'],
          systemPromptOverride: 'roster-supplied-override-body',
        } as never,
      };
      const tool = createDelegateTool({ host: buildHost(director), roster: rosterWithOverride });
      await exec(tool, { role: 'custom-with-override', task: 'x', ...BOUNDARY }, null as never, {
        signal: new AbortController().signal,
      });
      const cfg = captured[0]!;
      const override = String(cfg.systemPromptOverride ?? '');
      expect(override).toContain('Launch-mode guidance (delegate):');
      expect(override).toContain('roster-supplied-override-body');
      // The roster override must NOT be clobbered (regression: prior IIFE
      // only read `i.systemPromptOverride`, dropping the roster value).
      expect(override).not.toMatch(/Launch-mode guidance \(delegate\):\s*$/);
      // Mirror the established sibling-test cleanup pattern (see lines
      // 248, 314, 416, 547, 647, 703, 757) so the live Director and any
      // FleetBus filters registered by buildLiveDirector() are released.
      await director.shutdown();
    });

    it('layers roster + caller overrides in precedence order when both are distinct', async () => {
      // Regression test: when a roster role supplies its own
      // `systemPromptOverride` AND the delegate caller supplies a distinct
      // `systemPromptOverride`, both must survive into the layered
      // override in order: `[preface] + [roster] + [caller]`. The
      // upstream `cfg.systemPromptOverride = i.systemPromptOverride`
      // assignment at the role-path must NOT clobber the roster value
      // before the IIFE reads it.
      director = buildLiveDirector();
      const captured: Array<Record<string, unknown>> = [];
      const origSpawn = director.spawn.bind(director);
      director.spawn = (async (cfg: Record<string, unknown>, price?: unknown) => {
        captured.push(cfg);
        return origSpawn(cfg as never, price as never);
      }) as never;
      const rosterWithOverride = {
        ...FLEET_ROSTER,
        'custom-with-override': {
          ...FLEET_ROSTER['bug-hunter'],
          systemPromptOverride: 'roster-supplied-override-body',
        } as never,
      };
      const tool = createDelegateTool({ host: buildHost(director), roster: rosterWithOverride });
      await exec(
        tool,
        {
          role: 'custom-with-override',
          task: 'x',
          ...BOUNDARY,
          systemPromptOverride: 'caller-supplied-override-body',
        },
        null as never,
        { signal: new AbortController().signal },
      );
      const cfg = captured[0]!;
      const override = String(cfg.systemPromptOverride ?? '');
      expect(override).toContain('Launch-mode guidance (delegate):');
      expect(override).toContain('roster-supplied-override-body');
      expect(override).toContain('caller-supplied-override-body');
      // Ordering: preface first, then roster, then caller. Caller wins
      // last because director-prompts.ts layers the override last.
      const prefaceIdx = override.indexOf('Launch-mode guidance (delegate):');
      const rosterIdx = override.indexOf('roster-supplied-override-body');
      const callerIdx = override.indexOf('caller-supplied-override-body');
      expect(prefaceIdx).toBeGreaterThanOrEqual(0);
      expect(rosterIdx).toBeGreaterThan(prefaceIdx);
      expect(callerIdx).toBeGreaterThan(rosterIdx);
      // Mirror the established sibling-test cleanup pattern (see lines
      // 248, 314, 416, 547, 647, 703, 757) so the live Director and any
      // FleetBus filters registered by buildLiveDirector() are released.
      await director.shutdown();
    });

    it('returns an empty-result error when awaitTasks resolves with []', async () => {
      const d = fakeDirector({ awaitTasks: vi.fn(async () => []) });
      const tool = createDelegateTool({ host: buildHost(d), roster: FLEET_ROSTER });
      const out = (await exec(tool, { role: 'bug-hunter', task: 'x', ...BOUNDARY }, null as never, {
        signal: new AbortController().signal,
      })) as { ok: boolean; stopReason?: string; error?: string };
      expect(out.ok).toBe(false);
      expect(out.stopReason).toBe('error');
      expect(out.error).toMatch(/no task result/i);
    });

    it('returns a host-timeout when awaitTasks rejects', async () => {
      const d = fakeDirector({
        awaitTasks: vi.fn(async () => Promise.reject(new Error('fleet gone'))),
      });
      const tool = createDelegateTool({ host: buildHost(d), roster: FLEET_ROSTER });
      const out = (await exec(tool, { role: 'bug-hunter', task: 'x', ...BOUNDARY }, null as never, {
        signal: new AbortController().signal,
      })) as { ok: boolean; stopReason?: string };
      expect(out.ok).toBe(false);
      expect(out.stopReason).toBe('host_timeout');
    });

    it('returns a structured error when spawn throws (catch block)', async () => {
      const d = fakeDirector({ spawn: vi.fn(async () => Promise.reject(new Error('spawn boom'))) });
      const tool = createDelegateTool({
        host: buildHost(d),
        roster: FLEET_ROSTER,
        events: new EventBus(),
      });
      const out = (await exec(tool, { role: 'bug-hunter', task: 'x', ...BOUNDARY }, null as never, {
        signal: new AbortController().signal,
      })) as { ok: boolean; stopReason?: string; error?: string };
      expect(out.ok).toBe(false);
      expect(out.stopReason).toBe('error');
      expect(out.error).toMatch(/spawn boom/);
    });

    it('tolerates a throwing snapshot() (cost stays undefined)', async () => {
      const d = fakeDirector({
        snapshot: vi.fn(() => {
          throw new Error('no usage');
        }),
      });
      const tool = createDelegateTool({ host: buildHost(d), roster: FLEET_ROSTER });
      const out = (await exec(tool, { role: 'bug-hunter', task: 'x', ...BOUNDARY }, null as never, {
        signal: new AbortController().signal,
      })) as { ok: boolean };
      expect(out.ok).toBe(true);
    });

    it('resets the idle timer on subagent progress events (bump + arm)', async () => {
      let resolveAwait!: (r: unknown) => void;
      const d = fakeDirector({
        awaitTasks: () =>
          new Promise<unknown[]>((r) => {
            resolveAwait = r as (r: unknown) => void;
          }),
      });
      const tool = createDelegateTool({
        host: buildHost(d),
        roster: FLEET_ROSTER,
        defaultTimeoutMs: 60_000,
      });
      const execP = exec(tool, { role: 'bug-hunter', task: 'x', ...BOUNDARY }, null as never, {
        signal: new AbortController().signal,
      });
      // Let the delegate progress past spawn/assign/filter-registration to awaitTasks.
      await new Promise((r) => setTimeout(r, 0));
      // Fire a progress event for the subagent while the await is pending → bump → arm.
      (
        d as never as { fleet: { emit: (t: string, p: { subagentId?: string }) => void } }
      ).fleet.emit('tool.executed', { subagentId: 'sub-1' });
      resolveAwait([
        {
          status: 'success',
          result: 'ok',
          iterations: 2,
          toolCalls: 2,
          durationMs: 8,
          subagentId: 'sub-1',
          taskId: 'task-1',
        },
      ]);
      const out = (await execP) as { ok: boolean };
      expect(out.ok).toBe(true);
    });

    it('hintForKind surfaces budget_timeout hint with partial output', () => {
      const hint = hintForKind('budget_timeout', false, 0, { lastAssistantText: 'almost done' });
      expect(hint).toMatch(/wall.clock|timeoutMs/i);
      expect(hint).toMatch(/almost done|partial/i);
    });

    it('hintForKind surfaces budget_cost hint with partial output', () => {
      const hint = hintForKind('budget_cost', false, 0, { lastAssistantText: 'cost partial' });
      expect(hint).toMatch(/budget|exhausted/i);
      expect(hint).toMatch(/cost partial/i);
    });

    it('hintForKind surfaces budget hint without partial output', () => {
      const hint = hintForKind('budget_iterations', false, 0, undefined);
      expect(hint).toMatch(/budget|exhausted|maxIterations/i);
      expect(hint).not.toMatch(/partial output/i);
    });

    it('builds a non-success summary (status path)', async () => {
      // A failing task result exercises buildDelegateSummary's error branch.
      const d = fakeDirector({
        awaitTasks: vi.fn(async () => [
          {
            status: 'failed',
            result: '',
            iterations: 1,
            toolCalls: 1,
            durationMs: 5_000,
            subagentId: 'sub-1',
            taskId: 'task-1',
            error: { kind: 'tool_failed' },
          },
        ]),
      });
      const tool = createDelegateTool({ host: buildHost(d), roster: FLEET_ROSTER });
      const out = (await exec(tool, { role: 'bug-hunter', task: 'x', ...BOUNDARY }, null as never, {
        signal: new AbortController().signal,
      })) as { ok: boolean; summary?: string; hint?: string };
      expect(out.ok).toBe(false);
      expect(out.summary).toMatch(/failed/);
      expect(out.hint).toMatch(/ok:false|tool inside/i);
    });

    it('uses generous role defaults and declares self-managed timeout ownership', async () => {
      const spawned: Array<Record<string, unknown>> = [];
      const d = fakeDirector({
        spawn: vi.fn(async (cfg: Record<string, unknown>) => {
          spawned.push(cfg);
          return 'sub-1';
        }) as never,
      });
      const tool = createDelegateTool({ host: buildHost(d), roster: FLEET_ROSTER });

      expect(tool.managesOwnTimeout).toBe(true);
      expect(tool.inputSchema.properties?.['maxHandoffs']?.maximum).toBe(8);
      await exec(
        tool,
        { role: 'bug-hunter', task: 'audit the monorepo', ...BOUNDARY },
        null as never,
        { signal: new AbortController().signal },
      );

      expect(spawned[0]?.['timeoutMs']).toBeGreaterThanOrEqual(4 * 60 * 60 * 1000);
      expect(spawned[0]?.['maxIterations']).toBeGreaterThanOrEqual(5_000);
      expect(spawned[0]?.['maxToolCalls']).toBeGreaterThanOrEqual(15_000);
    });

    it('continues an explicit partial checkpoint with a fresh worker', async () => {
      const spawned: string[] = [];
      const assigned: string[] = [];
      let attempt = 0;
      const d = fakeDirector({
        spawn: vi.fn(async (cfg: { id?: string }) => {
          const id = cfg.id ?? `sub-${spawned.length + 1}`;
          spawned.push(id);
          return id;
        }) as never,
        assign: vi.fn(async (task: { id: string; description: string }) => {
          assigned.push(task.description);
          return task.id;
        }) as never,
        awaitTasks: vi.fn(async ([taskId]: string[]) => {
          attempt += 1;
          if (attempt === 1) {
            return [
              {
                status: 'success',
                result: 'Scanned packages A through M.',
                report: {
                  summary: 'First half complete.',
                  findings: ['A-M scanned.'],
                  files_examined: ['packages/a'],
                  confidence: 0.9,
                  suggested_next_steps: [],
                  completion: 'partial',
                  remaining_work: 'Scan packages N through Z and produce the final report.',
                },
                iterations: 20,
                toolCalls: 40,
                durationMs: 100,
                subagentId: spawned[0],
                taskId,
              },
            ];
          }
          return [
            {
              status: 'success',
              result: 'All packages scanned.',
              iterations: 10,
              toolCalls: 15,
              durationMs: 50,
              subagentId: spawned[1],
              taskId,
            },
          ];
        }) as never,
      });
      const tool = createDelegateTool({ host: buildHost(d), roster: FLEET_ROSTER });
      const out = (await exec(
        tool,
        { role: 'bug-hunter', task: 'Scan every package', maxHandoffs: 1, ...BOUNDARY },
        null as never,
        { signal: new AbortController().signal },
      )) as { ok: boolean; result?: string; handoffs?: Array<{ remainingWork: string }> };

      expect(out.ok).toBe(true);
      expect(out.result).toBe('All packages scanned.');
      expect(spawned).toHaveLength(2);
      expect(new Set(spawned).size).toBe(2);
      expect(assigned[1]).toContain('Scan packages N through Z');
      expect(assigned[1]).toContain('mail_send');
      expect(out.handoffs).toHaveLength(1);
    });

    it('continues recoverable read-only budget exhaustion from captured partial output', async () => {
      let attempt = 0;
      const assigned: string[] = [];
      const d = fakeDirector({
        assign: vi.fn(async (task: { id: string; description: string }) => {
          assigned.push(task.description);
          return task.id;
        }) as never,
        awaitTasks: vi.fn(async ([taskId]: string[]) => {
          attempt += 1;
          return attempt === 1
            ? [
                {
                  status: 'failed',
                  partial: { text: 'Reviewed packages A-M.', source: 'runner', capturedAt: 1 },
                  error: {
                    kind: 'budget_tool_calls',
                    message: 'tool budget exhausted',
                    retryable: false,
                  },
                  iterations: 50,
                  toolCalls: 100,
                  durationMs: 500,
                  subagentId: 'architect-first',
                  taskId,
                },
              ]
            : [
                {
                  status: 'success',
                  result: 'Review complete.',
                  iterations: 10,
                  toolCalls: 20,
                  durationMs: 100,
                  subagentId: 'architect-second',
                  taskId,
                },
              ];
        }) as never,
      });
      const tool = createDelegateTool({ host: buildHost(d), roster: FLEET_ROSTER });
      const out = (await exec(
        tool,
        { role: 'architect', task: 'Review every package', maxHandoffs: 1, ...BOUNDARY },
        null as never,
        { signal: new AbortController().signal },
      )) as { ok: boolean; handoffs?: unknown[] };

      expect(out.ok).toBe(true);
      expect(out.handoffs).toHaveLength(1);
      expect(assigned[1]).toContain('Reviewed packages A-M');
      expect(assigned[1]).toContain('finish only the work that remains');
    });

    it('does not continue a partial checkpoint when maxHandoffs is zero', async () => {
      const partialResult = {
        status: 'success',
        result: 'checkpoint',
        report: {
          summary: 'Checkpoint only.',
          findings: [],
          files_examined: [],
          confidence: 0.8,
          suggested_next_steps: [],
          completion: 'partial',
          remaining_work: 'Finish the second half.',
        },
        iterations: 5,
        toolCalls: 5,
        durationMs: 20,
        subagentId: 'sub-1',
        taskId: 'task-1',
      };
      const d = fakeDirector({ awaitTasks: vi.fn(async () => [partialResult]) });
      const tool = createDelegateTool({ host: buildHost(d), roster: FLEET_ROSTER });
      const out = (await exec(
        tool,
        { role: 'bug-hunter', task: 'large scan', maxHandoffs: 0, ...BOUNDARY },
        null as never,
        { signal: new AbortController().signal },
      )) as { ok: boolean; status?: string; stopReason?: string; hint?: string };

      expect(out.ok).toBe(false);
      expect(out.status).toBe('partial');
      expect(out.stopReason).toBe('handoff_limit');
      expect(out.hint).toContain('maxHandoffs');
    });
  });
});
