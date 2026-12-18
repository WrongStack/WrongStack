/**
 * The live capture path: `captureCompletedTaskLearningForHost` routes
 * `## LEARNED [project]` blocks from ANY role's task output into the shared
 * cross-role buffer and folds task outcomes into it, exactly like role
 * buffers.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { SHARED_LEARNED_ROLE } from '@wrongstack/agent-catalog';
import type { TaskResult } from '@wrongstack/contracts/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureCompletedTaskLearningForHost } from '../src/host-learning.js';

const roots: string[] = [];

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'ws-host-shared-learning-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

function deps(projectRoot: string) {
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() };
  return {
    // The host function reads only the `container` (logger) and `projectRoot`
    // slice of MultiAgentDeps; assert the partial stub rather than building
    // the full deps graph.
    deps: { container: { safeResolve: () => logger }, projectRoot } as never,
    logger,
  };
}

function result(subagentId: string, status: 'success' | 'failed', text: string): TaskResult {
  return {
    subagentId,
    taskId: `${subagentId}-t`,
    status,
    result: text,
    iterations: 1,
    toolCalls: 0,
    durationMs: 10,
  };
}

const taggedOutput = [
  '## LEARNED [project]',
  'Always quote PowerShell file paths containing spaces in project scripts.',
].join('\n');

describe('captureCompletedTaskLearningForHost — project-wide routing', () => {
  it('captures [project] blocks from one role into the shared buffer only', () => {
    const root = newRoot();
    const { deps: hostDeps } = deps(root);
    captureCompletedTaskLearningForHost(
      result('w1', 'success', taggedOutput),
      hostDeps,
      new Map([['w1', { role: 'executor', skills: [] }]]),
    );

    const shared = readFileSync(
      path.join(root, '.wrongstack', 'agents', SHARED_LEARNED_ROLE, 'learned.md'),
      'utf8',
    );
    expect(shared).toContain('PowerShell');
    // The role buffer must NOT absorb the project-wide directive.
    const executorLearnedPath = path.join(
      root,
      '.wrongstack',
      'agents',
      'executor',
      'learned.md',
    );
    expect(existsSync(executorLearnedPath)).toBe(false);
  });

  it('notifies the scheduler for the shared buffer when a project-wide capture lands', () => {
    const root = newRoot();
    const { deps: hostDeps } = deps(root);
    const notified: string[] = [];
    captureCompletedTaskLearningForHost(
      result('w1', 'success', taggedOutput),
      hostDeps,
      new Map([['w1', { role: 'executor', skills: [] }]]),
      (role) => notified.push(role),
    );
    // The role capture has nothing to capture in a project-tagged-only output,
    // so only the shared buffer is announced for consolidation.
    expect(notified).toEqual([SHARED_LEARNED_ROLE]);
  });

  it('folds task outcomes into the shared buffer from a different role', () => {
    const root = newRoot();
    const { deps: hostDeps } = deps(root);
    captureCompletedTaskLearningForHost(
      result('w1', 'success', taggedOutput),
      hostDeps,
      new Map([['w1', { role: 'executor', skills: [] }]]),
    );

    // A failing task from a DIFFERENT role whose report exercises the same
    // anchor must credit the shared directive, not a role buffer.
    captureCompletedTaskLearningForHost(
      result('w2', 'failed', 'quoted PowerShell file paths containing spaces and project scripts'),
      hostDeps,
      new Map([['w2', { role: 'backend', skills: [] }]]),
    );

    const shared = readFileSync(
      path.join(root, '.wrongstack', 'agents', SHARED_LEARNED_ROLE, 'learned.md'),
      'utf8',
    );
    expect(shared).toContain('applied=1');
    expect(shared).toContain('wins=0');
    // The backend role never owned the directive — nothing to attribute there.
    expect(existsSync(path.join(root, '.wrongstack', 'agents', 'backend', 'learned.md'))).toBe(
      false,
    );
  });
});
