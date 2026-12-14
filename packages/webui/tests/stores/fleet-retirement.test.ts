import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useFleetStore } from '../../src/stores/fleet-store.js';

const fleet = useFleetStore.getState;
beforeEach(() => {
  vi.useFakeTimers();
  fleet().clear();
});
afterEach(() => {
  fleet().clear();
  vi.useRealTimers();
});

it('bounds all terminal outcomes without a removal frame and protects reused workers', () => {
  for (const status of ['success', 'failed', 'stopped', 'timeout'] as const) {
    fleet().applyEvent({ kind: 'spawned', subagentId: status });
    fleet().applyEvent({ kind: 'task_completed', subagentId: status, status });
  }
  fleet().applyEvent({ kind: 'task_started', subagentId: 'stopped' });
  expect(fleet().agents.size).toBe(4);
  vi.advanceTimersByTime(15 * 60_000 + 1);
  expect([...fleet().agents.keys()]).toEqual(['stopped']);
  expect(fleet().agents.get('stopped')?.completedAt).toBeUndefined();
});

it('bounds status-only workers when task and removal frames are missing', () => {
  const subagentId = 'monitor';
  fleet().pushAgentTimelineEntry({
    subagentId,
    agentName: 'Monitor',
    content: 'done',
    status: 'completed',
    kind: 'status',
    iteration: 1,
    ts: new Date().toISOString(),
  });
  vi.advanceTimersByTime(120_000);
  expect(fleet().agents.has(subagentId)).toBe(false);
});

function monitorStatus(status: string, ts: string, sessionId = 'owner') {
  fleet().pushAgentTimelineEntry({
    subagentId: 'worker',
    sessionId,
    agentName: 'Worker',
    content: status,
    status,
    kind: 'status',
    iteration: 1,
    ts,
  });
}

it.each([
  ['completed', 'completed'],
  ['failed', 'failed'],
  ['timeout', 'timeout'],
  ['stopped', 'stopped'],
  ['budget_exhausted', 'failed'],
  ['cancelled', 'stopped'],
])('retires a running worker on %s alone and clamps future timestamps', (status, expected) => {
  fleet().applyEvent({ kind: 'spawned', subagentId: 'worker', sessionId: 'owner' });
  const now = Date.now();
  monitorStatus(status, new Date(now + 60_000).toISOString());
  expect(fleet().agents.get('worker')).toMatchObject({ status: expected, completedAt: now });
  vi.advanceTimersByTime(120_000);
  expect(fleet().agents.has('worker')).toBe(false);
});

it('uses receipt time for malformed timestamps without resetting an existing outcome', () => {
  const now = Date.now();
  monitorStatus('timeout', 'not a timestamp');
  vi.advanceTimersByTime(1000);
  monitorStatus('completed', new Date().toISOString());
  expect(fleet().agents.get('worker')).toMatchObject({ status: 'timeout', completedAt: now });
});

it('ignores foreign sessions and non-terminal frames, and protects a promoted leader', () => {
  const worker = { subagentId: 'worker', sessionId: 'owner' };
  fleet().applyEvent({ kind: 'spawned', ...worker });
  const ts = new Date().toISOString();
  monitorStatus('failed', ts, 'other');
  monitorStatus('waiting', ts);
  monitorStatus('starting', ts);
  expect(fleet().agents.get('worker')?.status).toBe('running');
  fleet().applyEvent({ kind: 'leader_updated', ...worker });
  monitorStatus('stopped', ts);
  expect(fleet().agents.get('worker')).toMatchObject({ status: 'running', isLeader: true });
});

it('ignores late telemetry and transcript presence until the next start', () => {
  const subagentId = 'worker';
  fleet().applyEvent({ kind: 'spawned', subagentId });
  fleet().applyEvent({ kind: 'removed', subagentId });
  fleet().pushAgentTimelineEntry({
    subagentId,
    agentName: 'Worker',
    content: 'late',
    kind: 'text',
    iteration: 1,
    ts: new Date().toISOString(),
  });
  fleet().applyEvent({ kind: 'ctx_pct', subagentId, load: 0.4 });
  expect(fleet().agents.has(subagentId)).toBe(false);
  fleet().applyEvent({ kind: 'spawned', subagentId });
  expect(fleet().agents.get(subagentId)?.status).toBe('running');
});

it('reconciles an existing worker on reconnect without refreshing its expiry', () => {
  const subagentId = 'worker';
  fleet().applyEvent({ kind: 'spawned', subagentId, sessionId: 'owner' });
  vi.advanceTimersByTime(1000);
  const endedAt = new Date().toISOString();
  const history = [{ subagentId, status: 'completed', endedAt, task: 'Report' }];
  vi.advanceTimersByTime(90_000);
  fleet().hydrateAgentSessions(history, 'other');
  expect(fleet().agents.get(subagentId)?.status).toBe('running');
  fleet().hydrateAgentSessions(history, 'owner');
  expect(fleet().agents.get(subagentId)).toMatchObject({
    status: 'completed',
    completedAt: Date.parse(endedAt),
    description: 'Report',
  });
  vi.advanceTimersByTime(29_999);
  fleet().hydrateAgentSessions(history, 'owner');
  expect(fleet().agents.has(subagentId)).toBe(true);
  vi.advanceTimersByTime(1);
  expect(fleet().agents.has(subagentId)).toBe(false);
});

it('retires expired known workers on reconnect without dropping replay text', () => {
  const subagentId = 'worker';
  fleet().applyEvent({ kind: 'spawned', subagentId, sessionId: 'owner' });
  fleet().applyEvent({ kind: 'iteration_summary', subagentId, tokensIn: 4, tokensOut: 2 });
  const ts = new Date().toISOString();
  vi.advanceTimersByTime(120_001);
  const line = {
    id: 'm',
    subagentId,
    agentName: 'Worker',
    kind: 'text' as const,
    iteration: 1,
    content: 'result',
    ts,
  };
  const record = { subagentId, status: 'failed', endedAt: ts, transcript: [line] };
  fleet().hydrateAgentSessions([record, record], 'owner');
  expect(fleet().agents.has(subagentId)).toBe(false);
  expect(fleet().retiredIds?.has(subagentId)).toBe(true);
  expect(fleet().getAgentTranscript(subagentId)).toContainEqual(line);
  expect([fleet().fleetTokensIn, fleet().fleetTokensOut]).toEqual([0, 0]);
});

it.each(['spawned', 'task_started'] as const)('rejects stale terminal frames after %s', (kind) => {
  const worker = { subagentId: 'worker', sessionId: 'owner' };
  fleet().applyEvent({ kind: 'spawned', ...worker });
  vi.advanceTimersByTime(1000);
  const past = new Date().toISOString();
  fleet().applyEvent({ kind: 'task_completed', ...worker, status: 'success' });
  vi.advanceTimersByTime(1000);
  fleet().applyEvent({ kind, ...worker });
  fleet().hydrateAgentSessions(
    [{ subagentId: 'worker', status: 'failed', endedAt: past }],
    'owner',
  );
  monitorStatus('stopped', past);
  vi.advanceTimersByTime(120_000);
  expect(fleet().agents.get('worker')?.status).toBe('running');
  monitorStatus('completed', new Date().toISOString());
  expect(fleet().agents.get('worker')?.status).toBe('completed');
});

it.each(['monitor', 'replay'] as const)(
  'accepts a %s outcome produced before the start frame reached the browser',
  (source) => {
    const worker = { subagentId: 'worker', sessionId: 'owner', attemptStartedAt: Date.now() };
    vi.advanceTimersByTime(1000);
    const ts = new Date().toISOString();
    vi.advanceTimersByTime(1000);
    fleet().applyEvent({ kind: 'task_started', ...worker });
    if (source === 'monitor') monitorStatus('completed', ts);
    else
      fleet().hydrateAgentSessions(
        [{ subagentId: 'worker', status: 'completed', endedAt: ts }],
        'owner',
      );
    expect(fleet().agents.get('worker')).toMatchObject({
      status: 'completed',
      completedAt: Date.parse(ts),
    });
  },
);

it('rearms expiry after the wall clock rolls back with no intervening events', () => {
  monitorStatus('completed', new Date().toISOString());
  vi.setSystemTime(Date.now() - 30_000);
  vi.advanceTimersByTime(120_000);
  expect(fleet().agents.has('worker')).toBe(true);
  vi.advanceTimersByTime(30_000);
  expect(fleet().agents.has('worker')).toBe(false);
});

it('keeps old replay text without giving finished history another live lifetime', () => {
  const ts = new Date(Date.now() - 3_600_000).toISOString();
  const subagentId = 'old';
  const history = {
    subagentId,
    status: 'completed',
    endedAt: ts,
    transcript: [
      {
        id: 'm',
        subagentId,
        agentName: 'Past',
        kind: 'text' as const,
        iteration: 1,
        content: 'result',
        ts,
      },
    ],
  };
  fleet().hydrateAgentSessions([history], 'session');
  expect(fleet().getAgentTranscript(subagentId)[0]?.content).toBe('result');
  expect(fleet().agents.has(subagentId)).toBe(false);
});
