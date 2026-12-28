import { EventBus } from '@wrongstack/contracts/kernel/events';
import type {
  SubagentRunContext,
  SubagentRunOutcome,
  TaskSpec,
} from '@wrongstack/contracts/types/multi-agent';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { vi } from 'vitest';
import type { DelegateHost } from '../src/delegate-tool.js';
import { Director } from '../src/director.js';

/**
 * Every call in this file exercises the historical BLOCKING contract, so the
 * helper pins `wait: true` (an explicit `wait` in the input still wins).
 * Background-mode behaviour lives in delegate-background.test.ts.
 */
function exec(tool: Tool, input: unknown, ctx?: unknown, opts?: { signal?: AbortSignal }) {
  return tool.execute(
    { wait: true, ...(input as Record<string, unknown>) },
    ctx as never,
    opts as { signal: AbortSignal },
  );
}

/** Owning session for coordinator-scoped work under test. */
const TEST_SESSION_ID = 'sess_test';

/**
 * Valid boundary shared by the happy-path calls. `delegate` enforces an
 * explicit scope plus at least one concrete out-of-scope non-goal on every
 * assignment; tests that exercise other behavior still need to satisfy that
 * gate, exactly like a real leader.
 */
const BOUNDARY = {
  scope: 'The named target only — read, verify, report.',
  outOfScope: ['Do not modify any files', 'Do not fix issues you discover'],
} as const;

function buildLiveDirector(): Director {
  const buses = new Map<string, EventBus>();
  const runner = vi.fn(
    async (task: TaskSpec, ctx: SubagentRunContext): Promise<SubagentRunOutcome> => {
      const bus = buses.get(ctx.subagentId)!;
      bus.emit('iteration.started', { ctx: null as never, index: 1 });
      bus.emit('tool.executed', { id: 'mock', name: 'mock', durationMs: 5, ok: true });
      bus.emit('provider.response', {
        ctx: null as never,
        model: 'test-model',
        usage: { input: 100, output: 50 },
        stopReason: 'end_turn',
      });
      return {
        result: `done:${task.description}`,
        iterations: 1,
        toolCalls: 1,
      };
    },
  );
  const d = new Director({
    sessionId: TEST_SESSION_ID,
    config: {
      coordinatorId: 'delegate-test',
      doneCondition: { type: 'all_tasks_done' },
      maxConcurrent: 4,
    },
    runner,
  });
  // Hook every spawn into a fresh EventBus and wire it to the
  // FleetBus so the in-line runner's events route through.
  const origSpawn = d.spawn.bind(d);
  d.spawn = async (config, priceLookup) => {
    const id = await origSpawn(config, priceLookup);
    const bus = new EventBus();
    buses.set(id, bus);
    d.fleet.attach(id, bus);
    return id;
  };
  return d;
}

function buildHost(initial: Director | null, promoted?: Director | null): DelegateHost {
  let live = initial;
  return {
    isDirectorMode: () => !!live,
    ensureDirector: async () => live,
    promoteToDirector: async () => {
      if (live) return live;
      live = promoted ?? null;
      return live;
    },
  };
}

export { BOUNDARY, buildHost, buildLiveDirector, exec, TEST_SESSION_ID };

export function fakeDirector(
  over: {
    spawn?: () => Promise<string>;
    assign?: () => Promise<string>;
    awaitTasks?: () => Promise<unknown[]>;
    snapshot?: () => unknown;
  } = {},
) {
  const filters = new Map<string, Array<(e: { subagentId?: string }) => void>>();
  const fleet = {
    filter: vi.fn((type: string, fn: (e: { subagentId?: string }) => void) => {
      const arr = filters.get(type) ?? [];
      arr.push(fn);
      filters.set(type, arr);
      return () => {
        const a = filters.get(type);
        if (a) {
          const i = a.indexOf(fn);
          if (i >= 0) a.splice(i, 1);
        }
      };
    }),
    emit: (type: string, payload: { subagentId?: string }) => {
      for (const fn of filters.get(type) ?? []) fn(payload);
    },
  };
  return {
    fleet,
    spawn: over.spawn ?? (vi.fn(async () => 'sub-1') as never),
    assign: over.assign ?? (vi.fn(async () => 'task-1') as never),
    awaitTasks:
      over.awaitTasks ??
      (vi.fn(async () => [
        {
          status: 'success',
          result: 'ok',
          iterations: 1,
          toolCalls: 1,
          durationMs: 5,
          subagentId: 'sub-1',
          taskId: 'task-1',
        },
      ]) as never),
    snapshot: over.snapshot ?? (vi.fn(() => ({ perSubagent: {} })) as never),
  } as never as Director;
}
