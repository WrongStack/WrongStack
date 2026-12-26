import { describe, expect, it } from 'vitest';
import { DefaultMultiAgentCoordinator } from '../src/multi-agent-coordinator.js';

describe('Coordination Round 4 audit regressions (F3431, F3433)', () => {
  it('handles sync throw before runner dispatch without inFlight_underflow or stuck worker (F3431)', async () => {
    const coord = new DefaultMultiAgentCoordinator(
      { coordinatorId: 'test-f3431', maxConcurrent: 2, doneCondition: { type: 'all_tasks_done' } },
      { sessionId: 'sess-f3431' },
    );
    coord.setRunner(async (task, ctx) => ({
      subagentId: ctx.subagentId,
      taskId: task.id,
      status: 'success',
      iterations: 1,
      toolCalls: 0,
      durationMs: 1,
    }));

    const warnings: string[] = [];
    coord.on('warning', (w) => warnings.push(w.type));
    coord.once('task.assigned', () => {
      throw new Error('sync listener boom');
    });

    await coord.spawn({ id: 'w1', name: 'W1' });
    await coord.assign({ id: 't1', description: 'boom', subagentId: 'w1' });
    const [res] = await coord.awaitTasks(['t1'], { timeoutMs: 1000 });

    expect(res?.status).toBe('failed');
    expect(warnings).not.toContain('inFlight_underflow');
    expect(coord.getStatus().subagents[0]?.status).toBe('idle');
  });

  it('adds displaced iterations and emits done when a displaced worker finishes last (F3433)', async () => {
    const gates = new Map<string, () => void>();
    const started = new Map<string, () => void>();
    const startedP = (id: string) =>
      new Promise<void>((r) => {
        started.set(id, r);
      });

    const coord = new DefaultMultiAgentCoordinator(
      { coordinatorId: 'test-f3433', maxConcurrent: 4, doneCondition: { type: 'all_tasks_done' } },
      { sessionId: 'sess-f3433' },
    );
    coord.setRunner(async (task, ctx) => {
      started.get(task.id)?.();
      await new Promise<void>((r) => gates.set(task.id, r));
      return {
        subagentId: ctx.subagentId,
        taskId: task.id,
        status: 'success',
        result: task.id,
        iterations: task.id === 'task-old' ? 5 : 2,
        toolCalls: 0,
        durationMs: 1,
      };
    });

    let doneCount = 0;
    let doneTotal = -1;
    coord.on('done', (e) => {
      doneCount++;
      doneTotal = e.totalIterations;
    });

    const oldStarted = startedP('task-old');
    const newStarted = startedP('task-new');
    await coord.spawn({ id: 'reused', name: 'R1' });
    await coord.assign({ id: 'task-old', description: 'old', subagentId: 'reused' });
    await oldStarted;

    await coord.remove('reused');
    await coord.spawn({ id: 'reused', name: 'R2' });
    await coord.assign({ id: 'task-new', description: 'new', subagentId: 'reused' });
    await newStarted;

    gates.get('task-new')!();
    await coord.awaitTasks(['task-new'], { timeoutMs: 2000 });
    gates.get('task-old')!();
    await coord.awaitTasks(['task-old'], { timeoutMs: 2000 });

    expect(doneCount).toBe(1);
    expect(doneTotal).toBe(7);
    expect(coord.getStatus().totalIterations).toBe(7);
  });
});
