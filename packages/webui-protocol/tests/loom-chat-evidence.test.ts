import { describe, expect, it } from 'vitest';
import { parseLoomChatState } from '../src/loom.js';

function parseRun(extra: Record<string, unknown>) {
  const { runs } = parseLoomChatState({
    sessionId: 's',
    runs: [{ runId: 'r', ref: 'bundled:x', status: 'running', ...extra }],
  });
  expect(runs).toHaveLength(1);
  return runs[0];
}

describe('loom chat run evidence', () => {
  it('keeps the initiator, work link, cost limit and check attempts', () => {
    const checks = [
      { step: 'test', attempt: 1, outcome: 'failed', exitCode: 1 },
      { step: 'test', attempt: 2, outcome: 'passed', exitCode: 0 },
      { step: 'lint', attempt: 1, outcome: 'skipped' },
    ];
    expect(
      parseRun({
        startedBy: 'agent',
        workRef: 'goal:board7:card3',
        maxCostUsd: 2,
        checks,
        earlierChecks: 4,
      }),
    ).toMatchObject({
      startedBy: 'agent',
      workRef: 'goal:board7:card3',
      maxCostUsd: 2,
      checks,
      earlierChecks: 4,
    });
  });

  it('accepts a fleet work link', () => {
    expect(parseRun({ startedBy: 'agent', workRef: 'fleet:task5' })).toHaveProperty(
      'workRef',
      'fleet:task5',
    );
  });

  it.each([
    ['a user run', { startedBy: 'user', workRef: 'fleet:task5' }],
    ['an unknown format', { startedBy: 'agent', workRef: 'other:task5' }],
    ['an oversized link', { startedBy: 'agent', workRef: `fleet:${'x'.repeat(200)}` }],
    ['no link', { startedBy: 'agent' }],
  ])('drops the work link for %s', (_name, extra) => {
    expect(parseRun(extra)).not.toHaveProperty('workRef');
  });

  it('drops an unknown initiator and an invalid cost limit', () => {
    const run = parseRun({ startedBy: 'robot', maxCostUsd: -1 });
    expect(run).not.toHaveProperty('startedBy');
    expect(run).not.toHaveProperty('maxCostUsd');
  });

  it('drops malformed check attempts and exit codes', () => {
    const ok = { step: 'test', attempt: 1, outcome: 'passed' };
    const run = parseRun({
      checks: [
        null,
        { ...ok, step: 1 },
        { ...ok, step: '' },
        { ...ok, step: 'x'.repeat(201) },
        { ...ok, attempt: '1' },
        { ...ok, attempt: 1.5 },
        { ...ok, attempt: 0 },
        { ...ok, outcome: 'maybe' },
        { ...ok, exitCode: 1.5 },
        { ...ok, exitCode: 'x' },
      ],
      earlierChecks: 1.5,
    });
    expect(run?.checks).toEqual([ok, ok]);
    expect(run).not.toHaveProperty('earlierChecks');
  });

  it('keeps the 20 newest attempts and omits a count without evidence', () => {
    const checks = Array.from({ length: 25 }, (_, i) => ({
      step: 'test',
      attempt: i + 1,
      outcome: 'passed',
    }));
    expect(parseRun({ checks })?.checks?.map((c) => c.attempt)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 6),
    );
    expect(parseRun({ checks: 'x', earlierChecks: 3 })).not.toHaveProperty('earlierChecks');
  });
});
