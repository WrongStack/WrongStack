import { EventBus } from '@wrongstack/contracts/kernel/events';
import { describe, expect, it, vi } from 'vitest';
import { parseHqEventPayload } from '../src/protocol/event-payload-validation.js';
import type { HqWorktreeEventPayload } from '../src/protocol.js';
import type { HqPublisher } from '../src/publisher.js';
import { startWorktreeTelemetryBridge } from '../src/worktree-bridge.js';

function fakePublisher(spy: ReturnType<typeof vi.fn>): HqPublisher {
  return {
    publishEvent: (o: { type: string; payload: unknown }) => {
      spy(o);
      return {} as never;
    },
  } as unknown as HqPublisher;
}

describe('startWorktreeTelemetryBridge', () => {
  it('forwards worktree.allocated', () => {
    const events = new EventBus();
    const spy = vi.fn();
    const publisher = fakePublisher(spy);
    const stop = startWorktreeTelemetryBridge({ events, publisher, sessionId: 's1' });
    events.emit('worktree.allocated', {
      handleId: 'h1',
      ownerId: 'phase-1',
      ownerLabel: 'Phase 1',
      slug: 'phase-1',
      dir: '/tmp/wt',
      branch: 'phase-1',
      baseBranch: 'main',
    });
    expect(spy).toHaveBeenCalledTimes(1);
    const call = spy.mock.calls[0]![0];
    expect(call.type).toBe('worktree.event');
    const payload: HqWorktreeEventPayload = call.payload;
    expect(payload.kind).toBe('allocated');
    expect(payload.handleId).toBe('h1');
    expect(payload.ownerId).toBe('phase-1');
    expect(payload.branch).toBe('phase-1');
    stop();
  });

  it('forwards worktree.committed with diff stats', () => {
    const events = new EventBus();
    const spy = vi.fn();
    const publisher = fakePublisher(spy);
    startWorktreeTelemetryBridge({ events, publisher });
    events.emit('worktree.committed', {
      handleId: 'h1',
      ownerId: 'phase-1',
      branch: 'phase-1',
      committed: true,
      insertions: 42,
      deletions: 7,
      files: 3,
      sha: 'abc123',
    });
    const payload: HqWorktreeEventPayload = spy.mock.calls[0]![0].payload;
    expect(payload.kind).toBe('committed');
    expect(payload.insertions).toBe(42);
    expect(payload.deletions).toBe(7);
    expect(payload.files).toBe(3);
    expect(payload.sha).toBe('abc123');
  });

  it('forwards worktree.conflict with conflict files', () => {
    const events = new EventBus();
    const spy = vi.fn();
    const publisher = fakePublisher(spy);
    startWorktreeTelemetryBridge({ events, publisher });
    events.emit('worktree.conflict', {
      handleId: 'h1',
      ownerId: 'phase-1',
      branch: 'phase-1',
      conflictFiles: ['a.ts', 'b.ts'],
    });
    const payload: HqWorktreeEventPayload = spy.mock.calls[0]![0].payload;
    expect(payload.kind).toBe('conflict');
    expect(payload.conflictFiles).toEqual(['a.ts', 'b.ts']);
  });

  it('forwards worktree.failed with error', () => {
    const events = new EventBus();
    const spy = vi.fn();
    const publisher = fakePublisher(spy);
    startWorktreeTelemetryBridge({ events, publisher });
    events.emit('worktree.failed', {
      handleId: 'h1',
      ownerId: 'phase-1',
      branch: 'phase-1',
      error: 'merge conflict',
    });
    const payload: HqWorktreeEventPayload = spy.mock.calls[0]![0].payload;
    expect(payload.kind).toBe('failed');
    expect(payload.error).toBe('merge conflict');
  });

  it('forwards worktree.merging and the failed stage, both accepted by the HQ validator', () => {
    const events = new EventBus();
    const spy = vi.fn();
    startWorktreeTelemetryBridge({ events, publisher: fakePublisher(spy) });
    events.emit('worktree.merging', {
      handleId: 'h1',
      ownerId: 'p1',
      branch: 'b',
      baseBranch: 'main',
    });
    events.emit('worktree.failed', {
      handleId: 'h1',
      ownerId: 'p1',
      error: 'lint-staged failed',
      stage: 'commit',
    });
    const [merging, failed] = spy.mock.calls.map((c) => c[0].payload as HqWorktreeEventPayload);
    expect(merging).toMatchObject({ kind: 'merging', baseBranch: 'main' });
    expect(failed).toMatchObject({ kind: 'failed', stage: 'commit' });
    for (const payload of [merging, failed]) {
      expect(parseHqEventPayload('worktree.event', payload).ok).toBe(true);
    }
  });

  it('forwards worktree.merged and worktree.released', () => {
    const events = new EventBus();
    const spy = vi.fn();
    const publisher = fakePublisher(spy);
    startWorktreeTelemetryBridge({ events, publisher });
    events.emit('worktree.merged', {
      handleId: 'h1',
      ownerId: 'p1',
      branch: 'b',
      baseBranch: 'main',
      squash: true,
    });
    events.emit('worktree.released', { handleId: 'h1', ownerId: 'p1', branch: 'b', kept: false });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0]![0].payload.kind).toBe('merged');
    expect(spy.mock.calls[0]![0].payload.squash).toBe(true);
    expect(spy.mock.calls[1]![0].payload.kind).toBe('released');
    expect(spy.mock.calls[1]![0].payload.kept).toBe(false);
  });

  it('disposer unsubscribes all listeners', () => {
    const events = new EventBus();
    const spy = vi.fn();
    const publisher = fakePublisher(spy);
    const stop = startWorktreeTelemetryBridge({ events, publisher });
    stop();
    events.emit('worktree.allocated', {
      handleId: 'h1',
      ownerId: 'p1',
      ownerLabel: 'P1',
      slug: 'p1',
      dir: '/x',
      branch: 'b',
      baseBranch: 'main',
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('never throws on publisher failure', () => {
    const events = new EventBus();
    const publisher = {
      publishEvent: () => {
        throw new Error('boom');
      },
    } as unknown as HqPublisher;
    const stop = startWorktreeTelemetryBridge({ events, publisher });
    expect(() =>
      events.emit('worktree.allocated', {
        handleId: 'h1',
        ownerId: 'p1',
        ownerLabel: 'P1',
        slug: 'p1',
        dir: '/x',
        branch: 'b',
        baseBranch: 'main',
      }),
    ).not.toThrow();
    stop();
  });

  it('mergeBranch detects squash merge conflicts even when git merge --squash exits 0', async () => {
    const { WorktreeManager } = await import('../../worktree/src/worktree-manager.js');
    const calls: string[][] = [];
    const wm = new WorktreeManager({
      projectRoot: '/tmp/wt-repo',
      run: async (args) => {
        calls.push(args);
        if (args[0] === 'status') return { code: 0, stdout: '', stderr: '' };
        if (args.includes('--git-common-dir')) return { code: 0, stdout: process.cwd(), stderr: '' };
        if (args.includes('--verify')) return { code: 0, stdout: 'b'.repeat(40), stderr: '' };
        if (args[0] === 'symbolic-ref') return { code: 0, stdout: 'refs/heads/main', stderr: '' };
        if (args[0] === 'for-each-ref') {
          return { code: 0, stdout: `refs/heads/wstack/ap/feat\0${'a'.repeat(40)}\0`, stderr: '' };
        }
        if (args.includes('--get-all')) return { code: 1, stdout: '', stderr: '' };
        if (args[0] === 'config') return { code: 0, stdout: 'Test\n', stderr: '' };
        if (args.includes('merge') && args.includes('--squash')) {
          return {
            code: 0,
            stdout: 'Auto-merging a.txt\nCONFLICT (content): Merge conflict in a.txt\n',
            stderr: '',
          };
        }
        if (args[0] === 'diff' && args.includes('--diff-filter=U')) {
          return { code: 0, stdout: 'a.txt\0', stderr: '' };
        }
        return { code: 0, stdout: '', stderr: '' };
      },
    });

    const res = await wm.mergeBranch('wstack/ap/feat', 'main');
    expect(res).toEqual({
      ok: false,
      conflict: true,
      conflictFiles: ['a.txt'],
      reason: 'merge conflict',
    });
    expect(calls.some((c) => c.includes('commit'))).toBe(false);
  });
});
