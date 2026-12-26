import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { describe, expect, it } from 'vitest';
import { wrongstackAcpPermissionPolicy } from '../src/acp-permission-bridge.js';
import { createDispatchOutcomeRecorder } from '../src/host-dispatch-outcomes.js';

describe('Round 8 fleet audit regressions (F3466, F3467)', () => {
  it('evaluates policy for read/search requests using unlisted path keys like file (F3466)', async () => {
    let evalCount = 0;
    const policy = wrongstackAcpPermissionPolicy({
      evaluate: async () => {
        evalCount++;
        return { permission: 'deny', source: 'user', reason: 'blocked' };
      },
      getTool: (name: string) => ({ name, capabilities: [] }) as never,
    } as never);

    const res = await policy({
      signal: new AbortController().signal,
      options: [
        { optionId: 'allow', kind: 'allow_once', name: 'Allow' },
        { optionId: 'deny', kind: 'reject_once', name: 'Deny' },
      ],
      toolCall: {
        toolCallId: 'tc1',
        kind: 'read',
        rawInput: { file: '/home/user/.ssh/id_rsa' },
      },
    } as never);

    expect((res as { optionId?: string }).optionId).toBe('deny');
    expect(evalCount).toBe(1);
  });

  it('does not double-count subsequent task spend on late status correction (F3467)', () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-f3467-test-'));
    try {
      const events = new EventBus();
      let cost = 0;
      const recorder = createDispatchOutcomeRecorder({
        events,
        projectRoot: root,
        director: () =>
          ({
            usage: {
              snapshot: () => ({ perSubagent: { w1: { cost, provider: 'p', model: 'm' } } }),
            },
            resolvedModelFor: () => ({ provider: 'p', model: 'm' }),
          }) as never,
      });

      recorder.onSpawnRouted({ subagentId: 'w1', role: 'executor', taskId: 'A' } as never);
      cost = 1.0;
      events.emit('subagent.task_completed', {
        subagentId: 'w1',
        taskId: 'A',
        status: 'success',
        durationMs: 10,
        iterations: 1,
        toolCalls: 0,
      });
      cost = 1.5;
      events.emit('subagent.task_completed', {
        subagentId: 'w1',
        taskId: 'B',
        status: 'success',
        durationMs: 10,
        iterations: 1,
        toolCalls: 0,
      });
      events.emit('subagent.task_completed', {
        subagentId: 'w1',
        taskId: 'A',
        status: 'failed',
        durationMs: 10,
        iterations: 1,
        toolCalls: 0,
      });

      const lines = readFileSync(join(root, '.wrongstack', 'agents', 'dispatch-log.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as { taskId: string; status: string; costUsd: number });
      const latestA = lines.filter((l) => l.taskId === 'A').at(-1);
      const latestB = lines.filter((l) => l.taskId === 'B').at(-1);
      expect(latestA?.costUsd).toBe(1.0);
      expect(latestB?.costUsd).toBe(0.5);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
