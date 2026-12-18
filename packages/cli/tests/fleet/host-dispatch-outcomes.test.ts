import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { summarizeDispatchLog } from '@wrongstack/agent-catalog';
import { EventBus } from '@wrongstack/contracts/kernel';
import {
  createDispatchOutcomeRecorder,
  type DispatchOutcomeDirectorPort,
} from '@wrongstack/fleet';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let projectRoot: string;

beforeEach(() => {
  projectRoot = mkdtempSync(path.join(tmpdir(), 'ws-dispatch-outcomes-'));
});

afterEach(() => {
  rmSync(projectRoot, { recursive: true, force: true });
});

function completed(
  events: EventBus,
  subagentId: string,
  status: 'success' | 'failed' | 'stopped' | 'timeout',
  taskId = `${subagentId}-t`,
) {
  events.emit('subagent.task_completed', {
    subagentId,
    taskId,
    status,
    iterations: 1,
    toolCalls: 1,
    durationMs: 1200,
  });
}

describe('dispatch outcome recorder', () => {
  it('records each task of a routed worker with its own spend and model', () => {
    const events = new EventBus();
    let cost = 0;
    const director = {
      usage: {
        snapshot: () => ({ perSubagent: { w1: { cost, provider: 'p', model: 'm' } } }),
      },
      resolvedModelFor: () => ({ provider: 'zai', model: 'glm' }),
    } satisfies DispatchOutcomeDirectorPort;
    const recorder = createDispatchOutcomeRecorder({
      events,
      director: () => director,
      projectRoot,
    });

    recorder.onSpawnRouted({
      at: '2026-10-20T10:00:00.000Z',
      role: 'test',
      source: 'description',
      method: 'heuristic',
      subagentId: 'w1',
    });
    cost = 0.4;
    completed(events, 'w1', 'success', 'w1-t1');
    cost = 1;
    completed(events, 'w1', 'failed', 'w1-t2');
    // A worker that never went through routing (a companion) is not graded.
    completed(events, 'companion-1', 'failed');
    recorder.dispose();
    completed(events, 'w1', 'success', 'w1-t3');

    const summary = summarizeDispatchLog(projectRoot);
    const test = summary.roles.find((row) => row.role === 'test');
    expect(summary.totals.outcomes).toBe(2);
    expect(test?.outcomes).toEqual({ success: 1, failed: 1, timeout: 0, stopped: 0 });
    // 0.4 for the first task, 0.6 for the second — not 0.4 + 1.0.
    expect(test?.costUsd).toBe(1);
    expect(test?.models).toEqual({ 'zai/glm': 2 });
    expect(summary.totals.outcomesByMethod.heuristic.success).toBe(1);
  });

  it('grades one task once even when its completion is emitted several times', () => {
    const events = new EventBus();
    const director = {
      usage: {
        snapshot: () => ({ perSubagent: { w1: { cost: 0.5, provider: 'p', model: 'm' } } }),
      },
      resolvedModelFor: () => ({ provider: 'p', model: 'm' }),
    } satisfies DispatchOutcomeDirectorPort;
    const recorder = createDispatchOutcomeRecorder({
      events,
      director: () => director,
      projectRoot,
    });
    recorder.onSpawnRouted({
      at: '2026-10-20T10:00:00.000Z',
      role: 'test',
      source: 'description',
      method: 'heuristic',
      subagentId: 'w1',
    });

    // The runner and the host lifecycle bridge can both report the same task,
    // and a terminate can fire them within milliseconds — a real project log
    // carried three 'stopped' outcome lines for one task.
    completed(events, 'w1', 'stopped', 'w1-t1');
    completed(events, 'w1', 'stopped', 'w1-t1');
    completed(events, 'w1', 'stopped', 'w1-t1');
    // A genuinely new task on the same reused worker still grades.
    completed(events, 'w1', 'success', 'w1-t2');
    recorder.dispose();

    const summary = summarizeDispatchLog(projectRoot);
    const test = summary.roles.find((row) => row.role === 'test');
    expect(summary.totals.outcomes).toBe(2);
    expect(test?.outcomes).toEqual({ success: 1, failed: 0, timeout: 0, stopped: 1 });
  });

  it('keeps the finalized status when the runner reported success before its guards ran', () => {
    const events = new EventBus();
    let cost = 0;
    const director = {
      usage: { snapshot: () => ({ perSubagent: { w1: { cost } } }) },
      resolvedModelFor: () => undefined,
    } satisfies DispatchOutcomeDirectorPort;
    const recorder = createDispatchOutcomeRecorder({
      events,
      director: () => director,
      projectRoot,
    });
    recorder.onSpawnRouted({
      at: '2026-10-20T10:00:00.000Z',
      role: 'test',
      source: 'description',
      method: 'heuristic',
      subagentId: 'w1',
    });

    // The runner emits success before its empty-response / unrecovered-tool
    // guards; the host bridge then finalizes the SAME task failed. The
    // correction must win, and the task's full spend must survive it.
    cost = 0.2;
    completed(events, 'w1', 'success', 'w1-t1');
    cost = 0.5;
    completed(events, 'w1', 'failed', 'w1-t1');
    completed(events, 'w1', 'failed', 'w1-t1'); // identical repeat dropped
    recorder.dispose();

    const summary = summarizeDispatchLog(projectRoot);
    const test = summary.roles.find((row) => row.role === 'test');
    expect(summary.totals.outcomes).toBe(1);
    expect(test?.outcomes).toEqual({ success: 0, failed: 1, timeout: 0, stopped: 0 });
    expect(test?.costUsd).toBe(0.5);
  });
});
