import type { TaskProgress } from '@wrongstack/contracts/types';
import { expectDefined } from '@wrongstack/core/utils';
import {
  type AISpecPhase,
  appendTaskProposal,
  DefaultTaskStore,
  decideReviewedTask,
  parseTaskProposal,
  renderProgress,
  TaskGenerator,
  TaskTracker,
  type TaskTrackerChange,
  verificationFromAcceptanceEnabled,
} from '@wrongstack/sdd';
import { sddState } from './state.js';
import { sortTasksForSddDisplay, taskStatusIcon } from './task-display.js';

/**
 * Format elapsed milliseconds as a human-readable string.
 */
export function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0ms';
  if (ms < 1000) return `${ms}ms`;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${remM}m`;
}

function acceptsTaskProposals(phase: AISpecPhase): boolean {
  return phase !== 'executing' && phase !== 'done';
}

/**
 * Take over a task list that another surface changed on disk, for example a
 * review answered in the WebUI. A live run is always ahead of its file, so this
 * never takes work back.
 */
export async function reloadTaskGraph(): Promise<void> {
  const tracker = sddState.getTaskTracker();
  const graph = sddState.getTaskGraph();
  if (!tracker || !graph) return;
  await tracker.flushPersistence();
  const stored = await sddState.getTaskStore()?.loadGraph(graph.id);
  if (!stored || stored.updatedAt <= graph.updatedAt || sddState.getTaskGraph() !== graph) return;
  // The board projector holds the same object.
  tracker.setGraph(Object.assign(graph, stored));
}

export async function trySaveTasksFromAIOutput(aiOutput: string): Promise<boolean> {
  const builder = sddState.getBuilder();
  if (!builder) return false;
  if (!acceptsTaskProposals(builder.getPhase())) {
    // The tasks are running: every surface looks for reported ones next, and
    // needs the current list for that.
    await reloadTaskGraph();
    return false;
  }
  const tasks = parseTaskProposal(aiOutput);
  return tasks.length > 0 && saveTaskGraph(tasks);
}

// Serialize the whole read/modify/save cycle, not just the store writes: two
// drafts based on the same snapshot would otherwise overwrite each other.
const graphSaves = new WeakMap<object, Promise<boolean>>();

/** No proposal: generate the fallback graph from the approved specification. */
export async function saveTaskGraph(tasks?: Record<string, unknown>[]): Promise<boolean> {
  const builder = sddState.getBuilder();
  const spec = builder?.getSession().spec;
  if (!builder || !spec) return false;
  const run = () => {
    if (sddState.getBuilder() !== builder || builder.getSession().spec?.id !== spec.id)
      return false;
    // Approval can advance the same builder and spec while this proposal waits.
    if (tasks && !acceptsTaskProposals(builder.getPhase())) return false;
    return persistTaskGraph(tasks);
  };
  const previous = graphSaves.get(builder) ?? Promise.resolve(true);
  const pending = previous.then(run, run);
  graphSaves.set(builder, pending);
  try {
    return await pending;
  } finally {
    if (graphSaves.get(builder) === pending) graphSaves.delete(builder);
  }
}

async function persistTaskGraph(tasks?: Record<string, unknown>[]): Promise<boolean> {
  const builder = sddState.getBuilder();
  const spec = builder?.getSession().spec;
  if (!builder || !spec) return false;
  const store = sddState.getTaskStore() ?? new DefaultTaskStore();
  const tracker = sddState.getTaskTracker() ?? new TaskTracker({ store });
  const liveGraph = sddState.getTaskGraph();
  let graph = liveGraph;
  const changes: TaskTrackerChange[] = [];
  const isCurrent = () =>
    sddState.getBuilder() === builder &&
    builder.getSession().spec?.id === spec.id &&
    sddState.getTaskGraph() === liveGraph;
  try {
    await tracker.flushPersistence();
    if (tasks) {
      // Synchronous tracker edits bypass graphSaves. Observe them until publication;
      // addEdge alone does not emit a node change, and updatedAt can tie within a ms.
      let edited = false;
      const unsubscribe = tracker.subscribe(() => {
        edited = true;
      });
      try {
        // Bound retries so a busy tracker cannot starve the builder's queue.
        let attemptsLeft = 3;
        while (true) {
          if (attemptsLeft-- === 0 || !isCurrent() || !acceptsTaskProposals(builder.getPhase()))
            return false;
          edited = false;
          const edgeCount = liveGraph?.edges.length;
          changes.length = 0;
          const draft = new TaskTracker({ store: new DefaultTaskStore() });
          if (liveGraph) {
            graph = structuredClone(liveGraph);
            draft.setGraph(graph);
          } else {
            graph = await draft.createGraph(spec.id, spec.title);
          }
          draft.subscribe((change) => changes.push(change));
          appendTaskProposal(spec, draft, graph, tasks);
          await draft.flushPersistence();
          if (!isCurrent() || !acceptsTaskProposals(builder.getPhase())) return false;
          if (edited || liveGraph?.edges.length !== edgeCount) continue;
          await store.saveGraph(graph);
          if (!liveGraph || (!edited && liveGraph.edges.length === edgeCount)) break;
          // The stale write may have landed last. Restore the acknowledged graph
          // before retrying so a failed or cancelled retry cannot leave it lost.
          await tracker.flushPersistence();
          if (!isCurrent()) return false;
          await store.saveGraph(liveGraph);
        }
      } finally {
        unsubscribe();
      }
    } else {
      if (!graph) {
        graph = await new TaskGenerator({
          taskTracker: tracker,
          verificationFromAcceptance: verificationFromAcceptanceEnabled(),
        }).generateFromSpec(spec);
        await tracker.flushPersistence();
      }
      // Coverage reconciliation can change graph metadata after the last node write.
      await store.saveGraph(graph);
    }
  } catch (error) {
    console.warn(
      JSON.stringify({
        level: 'warn',
        event: 'sdd.task_graph_create_failed',
        message: error instanceof Error ? error.message : String(error),
        timestamp: new Date().toISOString(),
      }),
    );
    return false;
  }
  if (!isCurrent() || !graph.nodes.size) return false;
  // The board projector holds the original graph as well as the tracker.
  // Publish the full snapshot before listeners redraw; never replay draft writes.
  if (tasks && liveGraph) graph = Object.assign(liveGraph, graph);
  sddState.setTaskStore(store);
  sddState.setTaskTracker(tracker, graph);
  if (tasks) tracker.setGraph(graph, changes);
  await builder.setTaskGraphId(graph.id);
  return true;
}

export function getTaskProgress(): TaskProgress | null {
  const tracker = sddState.getTaskTracker();
  if (!tracker) return null;
  return tracker.getProgress();
}

export function advanceToNextTask(): boolean {
  const tracker = sddState.getTaskTracker();
  if (!tracker) return false;
  const pending = tracker.getAllNodes({ status: ['pending'] });
  for (const n of pending) {
    if (tracker.canStart(n.id)) {
      tracker.updateNodeStatus(n.id, 'in_progress');
      return true;
    }
  }
  return false;
}

export function getTaskListText(): string | null {
  const tracker = sddState.getTaskTracker();
  if (!tracker) return null;
  const nodes = tracker.getAllNodes();
  if (nodes.length === 0) return null;
  return sortTasksForSddDisplay(nodes)
    .map((n, i) => {
      const status = taskStatusIcon(n.status);
      return `${i + 1}. ${status} [${n.priority}] ${n.title}`;
    })
    .join('\n');
}

export function renderTaskListWithProgress(): string | null {
  const tracker = sddState.getTaskTracker();
  if (!tracker) return null;
  const nodes = tracker.getAllNodes();
  if (nodes.length === 0) return null;

  const progress = tracker.getProgress();
  const phase = sddState.getPhase();
  const phaseLabel: Record<string, string> = {
    questioning: '❓ Questioning',
    spec_review: '📋 Spec Review',
    implementation: '🏗️ Implementation',
    task_review: '📝 Task Review',
    executing: '⚡ Executing',
    done: '✅ Done',
  };
  const lines = [
    `**${phaseLabel[phase ?? ''] ?? phase} — Task Status**`,
    '',
    renderProgress(progress),
    '',
  ];

  const sorted = sortTasksForSddDisplay(nodes);
  for (let i = 0; i < sorted.length; i++) {
    const n = expectDefined(sorted[i]);
    const status = taskStatusIcon(n.status);
    const title = n.title.length > 50 ? n.title.slice(0, 49) + '…' : n.title;
    let elapsed = '';
    if (n.status === 'in_progress' && n.startedAt)
      elapsed = ` · ${formatElapsed(Date.now() - n.startedAt)}`;
    lines.push(`${i + 1}. ${status} ${title}${elapsed}`);
  }
  return lines.join('\n');
}

export function getCurrentExecutingContext(): string | null {
  const tracker = sddState.getTaskTracker();
  if (!tracker) return null;
  const nodes = tracker.getAllNodes({ status: ['in_progress'] });
  if (nodes.length === 0) return null;
  const n = expectDefined(nodes[0]);
  const elapsed = n.startedAt ? ` · elapsed: ${formatElapsed(Date.now() - n.startedAt)}` : '';
  const progress = tracker.getProgress();
  return [
    `**NOW EXECUTING:** "${n.title}"${elapsed}`,
    `Description: ${n.description.split('\n')[0] ?? '(none)'}`,
    `Priority: ${n.priority} · Est: ${n.estimateHours ?? 0}h · Tags: ${(n.tags ?? []).join(', ') || 'none'}`,
    `Progress: ${progress.completed}/${progress.total} tasks (${progress.percentComplete}%)`,
  ].join('\n');
}

/**
 * Resolve a `/sdd done|skip|fail|review <N|title>` argument to a single task
 * node. Tries a 1-based index into the given (already filtered/sorted) node
 * list first, then an exact case-insensitive title, then a substring in either direction.
 * Centralizes the matching the four mutation subcommands used to duplicate.
 */
export function matchTaskNode<T extends { id: string; title: string }>(
  nodes: T[],
  query: string,
): T | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (Number.isInteger(num)) {
    return num >= 1 ? (nodes[num - 1] ?? null) : null;
  }
  const q = trimmed.toLowerCase();
  return (
    nodes.find((n) => n.title.toLowerCase() === q) ??
    nodes.find((n) => n.title.toLowerCase().includes(q) || q.includes(n.title.toLowerCase())) ??
    null
  );
}

export function markTaskCompleted(taskTitle: string): boolean {
  const tracker = sddState.getTaskTracker();
  if (!tracker) return false;
  const match = matchTaskNode(sortTasksForSddDisplay(tracker.getAllNodes()), taskTitle);
  if (
    !match ||
    !['pending', 'in_progress', 'review'].includes(match.status) ||
    !tracker.canStart(match.id)
  )
    return false;
  if (!decideReviewedTask(tracker, match.id, 'accept'))
    tracker.updateNodeStatus(match.id, 'completed');
  sddState.syncExecutionPhase();
  return true;
}

/** Accept every task that waits for review. Returns how many. */
export function acceptReviewedTasks(): number {
  const tracker = sddState.getTaskTracker();
  const waiting = tracker?.getAllNodes({ status: ['review'] }) ?? [];
  for (const node of waiting) if (tracker) decideReviewedTask(tracker, node.id, 'accept');
  if (waiting.length > 0) sddState.syncExecutionPhase();
  return waiting.length;
}

export function getTaskGraphId(): string | null {
  return sddState.getTaskGraphId();
}
export function getTaskTrackerExport(): TaskTracker | null {
  return sddState.getTaskTracker();
}
