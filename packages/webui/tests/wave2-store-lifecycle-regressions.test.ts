import { describe, expect, it } from 'vitest';
import { useCoordinatorMonitorStore } from '../src/stores/coordinator-monitor-store.js';
import { useTechStackStore } from '../src/stores/techstack-store.js';

describe('webui Wave 2 store lifecycle regressions (F924, F925)', () => {
  it('ignores stale jobCancelled so loading stays true for a newer active job', () => {
    const s = useTechStackStore.getState();
    s.clear();
    s.jobStarted('job-1', 'analyze');
    s.jobStarted('job-2', 'analyze');
    s.jobCancelled('job-1');
    expect(useTechStackStore.getState().activeJob?.id).toBe('job-2');
    expect(useTechStackStore.getState().loading).toBe(true);
  });

  it('keeps taskCounts accurate across non-linear and duplicate task transitions', () => {
    const store = useCoordinatorMonitorStore.for('wave2-f925');
    store.getState().clear();
    store.getState().pushTaskPending('t1', 'task 1');
    store.getState().pushTaskPending('t1', 'task 1');
    store.getState().failTask('t1', 'boom');
    expect(store.getState().taskCounts).toEqual({
      pending: 0,
      running: 0,
      completed: 0,
      failed: 1,
    });
  });
});
