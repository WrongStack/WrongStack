import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DefaultTaskStore, TaskGraphStore } from '@wrongstack/sdd';
import { expect, it, vi } from 'vitest';
import { sddState } from '../src/services/sdd/state.js';
import {
  advanceToNextTask,
  markTaskCompleted,
  saveTaskGraph,
  trySaveTasksFromAIOutput,
} from '../src/services/sdd/task-manager.js';
import { createTestSddSession } from './helpers/sdd-test-helpers.js';

it('keeps live transitions and publishes a blocked proposal once in memory and on disk', async () => {
  const root = fileURLToPath(new URL('../../../.temp_files/', import.meta.url));
  await fs.mkdir(root, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(root, 'sdd-live-'));
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    await createTestSddSession('Concurrent edits', tmp);
    const baseDir = path.join(tmp, 'graphs');
    const store = new TaskGraphStore({ baseDir });
    sddState.setTaskStore(store);
    expect(await saveTaskGraph([{ title: 'Existing' }])).toBe(true);
    const graph = sddState.getTaskGraph();
    const tracker = sddState.getTaskTracker();
    if (!tracker || !graph) throw new Error('Expected the initial graph');
    const observed: string[] = [];
    tracker.subscribe(({ type, node }) => observed.push(`${type}:${node.title}`));
    const save = store.saveGraph.bind(store);
    vi.spyOn(store, 'saveGraph').mockImplementationOnce(async (candidate) => {
      started.resolve();
      await release.promise;
      await save(candidate);
    });
    const proposal = saveTaskGraph([{ title: 'Build' }, { title: 'Test', dependsOn: ['t1'] }]);
    await started.promise;
    try {
      expect(advanceToNextTask()).toBe(true);
      expect(markTaskCompleted('Existing')).toBe(true);
      await tracker.flushPersistence();
      expect(graph.nodes.size).toBe(1);
    } finally {
      release.resolve();
    }
    expect(await proposal).toBe(true);
    expect(sddState.getTaskGraph()).toBe(graph);
    expect(tracker.getProgress()).toMatchObject({ total: 3, completed: 1 });
    expect(graph.edges).toHaveLength(1);
    expect(observed).toEqual([
      'status_changed:Existing',
      'status_changed:Existing',
      'node_added:Build',
      'node_added:Test',
    ]);
    await sddState.flushTaskWrites();
    expect(await new TaskGraphStore({ baseDir }).loadGraph(graph.id)).toEqual(graph);
  } finally {
    release.resolve();
    vi.restoreAllMocks();
    sddState.clearTaskState();
    sddState.setBuilder(null);
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

it.each(['executing', 'done'] as const)(
  'rejects a queued AI proposal when the session advances to %s',
  async (phase) => {
    const root = fileURLToPath(new URL('../../../.temp_files/', import.meta.url));
    await fs.mkdir(root, { recursive: true });
    const tmp = await fs.mkdtemp(path.join(root, 'sdd-queue-'));
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    try {
      const builder = await createTestSddSession('Queue', tmp);
      builder.setImplementation('Review tasks');
      const store = new DefaultTaskStore();
      sddState.setTaskStore(store);
      expect(await saveTaskGraph([{ title: 'Existing' }])).toBe(true);
      const graph = sddState.getTaskGraph();
      const tracker = sddState.getTaskTracker();
      if (!tracker || !graph) throw new Error('Expected the initial graph');
      const observed: string[] = [];
      tracker.subscribe(({ node }) => observed.push(node.title));
      const save = store.saveGraph.bind(store);
      const writes = vi.spyOn(store, 'saveGraph').mockImplementationOnce(async (candidate) => {
        started.resolve();
        await release.promise;
        await save(candidate);
      });
      const first = trySaveTasksFromAIOutput('[{"title":"First"}]');
      await started.promise;
      const queued = trySaveTasksFromAIOutput('[{"title":"Queued"}]');
      builder.approve();
      if (phase === 'done') builder.markDone();
      release.resolve();
      const results = await Promise.all([first, queued]);
      expect(builder.getPhase()).toBe(phase);
      expect(results).toEqual([true, false]);
      expect(writes).toHaveBeenCalledTimes(1);
      // The new list takes the place of the one nobody started.
      expect(observed).toEqual(['First', 'Existing']);
      expect([...graph.nodes.values()].map((node) => node.title)).toEqual(['First']);
      expect(await store.loadGraph(graph.id)).toEqual(graph);
    } finally {
      release.resolve();
      vi.restoreAllMocks();
      sddState.clearTaskState();
      sddState.setBuilder(null);
      await fs.rm(tmp, { recursive: true, force: true });
    }
  },
);

it('publishes only committed proposal nodes to the original graph and its subscribers', async () => {
  const root = fileURLToPath(new URL('../../../.temp_files/', import.meta.url));
  await fs.mkdir(root, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(root, 'sdd-events-'));
  try {
    await createTestSddSession('Board', tmp);
    const store = new DefaultTaskStore();
    sddState.setTaskStore(store);
    expect(await saveTaskGraph([{ title: 'Existing' }])).toBe(true);
    const graph = sddState.getTaskGraph();
    const tracker = sddState.getTaskTracker();
    if (!tracker || !graph) throw new Error('Expected the initial graph');

    const observed: unknown[] = [];
    const unsubscribe = tracker.subscribe(({ type, node }) => {
      observed.push([
        type,
        node.title,
        graph.nodes.size,
        graph.edges.length,
        tracker.getProgress().total,
      ]);
    });
    const proposal = [{ title: 'Build' }, { title: 'Test', dependsOn: ['t1'] }];
    vi.spyOn(store, 'saveGraph').mockRejectedValueOnce(new Error('store unavailable'));
    expect(await saveTaskGraph(proposal)).toBe(false);
    expect(observed).toEqual([]);
    expect(graph.nodes.size).toBe(1);

    const results = await Promise.all([
      saveTaskGraph(proposal),
      saveTaskGraph([{ title: 'Ship' }]),
    ]);
    expect(results).toEqual([true, true]);
    expect((await store.loadGraph(graph.id))?.nodes.size).toBe(1);
    // Each list replaces the one before it; listeners only ever see a finished graph.
    expect(observed).toEqual([
      ['node_added', 'Build', 2, 1, 2],
      ['node_added', 'Test', 2, 1, 2],
      ['node_removed', 'Existing', 2, 1, 2],
      ['node_added', 'Ship', 1, 0, 1],
      ['node_removed', 'Build', 1, 0, 1],
      ['node_removed', 'Test', 1, 0, 1],
    ]);
    expect(sddState.getTaskGraph()).toBe(graph);
    unsubscribe();
    expect(await saveTaskGraph([{ title: 'Follow-up' }])).toBe(true);
    expect(observed).toHaveLength(6);
  } finally {
    vi.restoreAllMocks();
    sddState.clearTaskState();
    sddState.setBuilder(null);
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
