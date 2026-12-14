import { EventBus } from '@wrongstack/contracts/kernel';
import { expect, it } from 'vitest';
import { AgentStatusTracker } from '../src/agent-status-tracker.js';

it('does not republish a removed worker on trailing activity', () => {
  const events = new EventBus();
  const sessionId = 'owner';
  const tracker = new AgentStatusTracker({
    events,
    sessionId,
    registry: { updateAgents: async () => {} },
  });
  const worker = { sessionId, subagentId: 'worker', taskId: 'first' };
  const visible = () => tracker.getAgents().some((a) => a.id === worker.subagentId);
  tracker.start();
  try {
    events.emit('subagent.spawned', worker);
    expect(visible()).toBe(true);
    events.emit('subagent.removed', { ...worker, reason: 'finished' });
    events.emit('subagent.iteration_summary', {
      ...worker,
      iteration: 2,
      toolCalls: 1,
      costUsd: 0,
    });
    expect(visible()).toBe(false);
    events.emit('subagent.spawned', { ...worker, taskId: 'second' });
    expect(visible()).toBe(true);
  } finally {
    tracker.stop();
  }
});
