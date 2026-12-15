import { describe, expect, it } from 'vitest';
import { readChatRuns, statusLabel } from '../src/loom/loom-chat-wire';

describe('readChatRuns', () => {
  it('keeps well-formed runs and their optional readings', () => {
    const runs = readChatRuns([
      {
        runId: 'lr_1',
        ref: 'user:gated',
        status: 'success',
        result: 'done',
        costUsd: 0.0125,
        elapsedMs: 4200,
        startedAt: '2026-12-10T10:00:00.000Z',
        updatedAt: '2026-12-10T10:00:04.200Z',
      },
    ]);
    expect(runs).toEqual([
      {
        runId: 'lr_1',
        ref: 'user:gated',
        status: 'success',
        result: 'done',
        costUsd: 0.0125,
        elapsedMs: 4200,
        startedAt: '2026-12-10T10:00:00.000Z',
        updatedAt: '2026-12-10T10:00:04.200Z',
      },
    ]);
  });

  it('drops malformed runs and malformed readings rather than failing the list', () => {
    const runs = readChatRuns([
      { runId: 'lr_1', ref: 'a', status: 'running', costUsd: -1, elapsedMs: 'fast' },
      { runId: 'lr_2', ref: 'b', status: 'nonsense' },
      { runId: 3, ref: 'c', status: 'running' },
      'not a run',
    ]);
    expect(runs).toEqual([{ runId: 'lr_1', ref: 'a', status: 'running' }]);
  });

  it('carries an approval only for a waiting run, fenced and with its expiry', () => {
    const waiting = readChatRuns([
      {
        runId: 'lr_1',
        ref: 'a',
        status: 'waiting',
        approval: {
          seq: 7,
          node: 'ask',
          message: 'Ship it?',
          options: ['go', 'stop', 2],
          expiresAt: '2026-12-10T10:05:00.000Z',
        },
      },
      {
        runId: 'lr_2',
        ref: 'b',
        status: 'running',
        approval: { seq: 1, node: 'ask', message: '', options: ['go'] },
      },
      { runId: 'lr_3', ref: 'c', status: 'waiting', approval: { seq: 0, node: 'ask' } },
    ]);
    expect(waiting?.[0]?.approval).toEqual({
      seq: 7,
      node: 'ask',
      message: 'Ship it?',
      options: ['go', 'stop'],
      expiresAt: '2026-12-10T10:05:00.000Z',
    });
    // An approval on a run that is not waiting, or with no seq/options, is not shown.
    expect(waiting?.[1]?.approval).toBeUndefined();
    expect(waiting?.[2]?.approval).toBeUndefined();
  });

  it('validates agent attribution, limits and check attempts independently of workflow success', () => {
    const check = { step: 'test', attempt: 1, outcome: 'failed', exitCode: 7 };
    const run = {
      runId: 'lr_1',
      ref: 'bundled:repeat-check',
      status: 'success',
      startedBy: 'agent',
      workRef: 'goal:b1:c1',
      maxCostUsd: 2,
    };
    const runs = readChatRuns([
      { ...run, checks: [check, { ...check, outcome: 'unknown' }, { ...check, attempt: -1 }] },
      { ...run, startedBy: 'fake', maxCostUsd: -2, workRef: 'not a link', checks: 'passed' },
    ]);
    expect(runs?.[0]).toMatchObject({ ...run, checks: [check] });
    expect(runs?.[1]).toEqual({ runId: 'lr_1', ref: 'bundled:repeat-check', status: 'success' });
  });

  it('answers undefined for a value that is not a run list', () => {
    expect(readChatRuns(undefined)).toBeUndefined();
    expect(readChatRuns({ runs: [] })).toBeUndefined();
    expect(readChatRuns([])).toEqual([]);
  });

  it('labels every status it accepts', () => {
    for (const status of [
      'starting',
      'start-failed',
      'running',
      'waiting',
      'success',
      'failure',
      'cancelled',
      'interrupted',
    ] as const) {
      expect(statusLabel(status)).toBeTruthy();
    }
  });
});
