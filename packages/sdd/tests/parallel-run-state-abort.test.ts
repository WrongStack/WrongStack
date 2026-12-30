import { describe, expect, it } from 'vitest';
import { SddParallelRunState } from '../src/sdd-parallel-run-state.js';

class TestRunState extends SddParallelRunState {
  isRunning() {
    return false;
  }
  async executeOne(): Promise<never> {
    throw new Error('not used');
  }
  setTaskModel() {
    return false;
  }
  splitTask() {
    return [];
  }
  public async park() {
    this.paused = true;
    await this.waitWhilePaused();
  }
  public triggerAbort(reason: string) {
    this.abortRun(reason);
  }
}

describe('SddParallelRunState abortRun paused-waiter wakeup regression', () => {
  it('wakes paused waiters promptly when abortRun is called', async () => {
    const st = new TestRunState({
      runId: 'r1',
      graph: { nodes: new Map(), edges: [] } as never,
      tracker: { getAllNodes: () => [] } as never,
      events: { emit() {}, on: () => () => {} } as never,
      projectRoot: process.cwd(),
      specTitle: 't',
      specPath: 's.md',
    } as never);
    const p = st.park().then(() => 'woke');
    queueMicrotask(() => st.triggerAbort('fatal'));
    const res = await Promise.race([
      p,
      new Promise<string>((r) => setTimeout(() => r('stalled'), 150)),
    ]);
    expect(res).toBe('woke');
  });
});
