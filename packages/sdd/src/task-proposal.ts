import type { Specification, TaskGraph, TaskNode } from '@wrongstack/contracts/types';
import { extractJSONArrayFromText } from './spec-builder-parsing.js';
import {
  acceptanceCriteriaBlock,
  derivedVerification,
  extractVerificationCommand,
  TaskGenerator,
} from './task-generator.js';
import type { TaskTracker } from './task-tracker.js';
import { verificationFromAcceptanceEnabled } from './verification-source.js';

/** Parse before allocating a graph: unrelated assistant replies must not create one. */
export function parseTaskProposal(text: string): Record<string, unknown>[] {
  const json = extractJSONArrayFromText(text);
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t) => t && typeof t === 'object' && typeof t.title === 'string' && t.title.trim(),
    );
  } catch {
    return [];
  }
}

/**
 * Shared by terminal and wizard. The caller owns persistence and the session link.
 *
 * A proposal is the whole task list: it takes the place of every task nobody
 * started. Started and finished work stays, and a proposed task with the title
 * of one of those means that task.
 */
export function applyTaskProposal(
  spec: Specification,
  tracker: TaskTracker,
  graph: TaskGraph,
  valid: Record<string, unknown>[],
): void {
  if (graph.specId !== spec.id) throw new Error('Task proposal belongs to another specification.');
  // Two passes: (1) create every node, recording every reference key by which
  // a `dependsOn` entry might name it (declared id, positional `t1`/`1`, title);
  // (2) resolve each task's `dependsOn` refs into real `depends_on` edges. This
  // is what turns a flat task list into a true dependency DAG — the scheduler
  // then runs independent tasks in parallel and dependent ones in order.
  const refMap = new Map<string, string>();
  const replaced = unstartedTasks(graph);
  const kept = new Map(
    [...graph.nodes.values()]
      .filter((node) => !replaced.has(node.id))
      .map((node) => [normalizeTaskRef(node.title), node.id]),
  );
  const created: Array<{ nodeId: string; task: Record<string, unknown> }> = [];
  const proposed = valid.map((task, i) => {
    let nodeId = kept.get(normalizeTaskRef(String(task.title)));
    if (nodeId === undefined) {
      nodeId = addTaskToTracker(tracker, task).id;
      created.push({ nodeId, task });
    }
    refMap.set(`t${i + 1}`, nodeId);
    refMap.set(String(i + 1), nodeId);
    refMap.set(normalizeTaskRef(String(task.title)), nodeId);
    return { nodeId, task };
  });
  // After the new ones exist: the last task of a requirement cannot be removed.
  for (const id of replaced) tracker.removeNode(id);
  // Declared ids are what `dependsOn` names; registered last so a later
  // task's positional or title alias can never shadow one.
  for (const { nodeId, task } of proposed) {
    if (typeof task.id === 'string' && task.id.trim()) {
      refMap.set(task.id.trim().toLowerCase(), nodeId);
    }
  }
  for (const { nodeId, task } of created) {
    const deps = Array.isArray(task.dependsOn) ? task.dependsOn : [];
    for (const ref of deps) {
      const depId = refMap.get(normalizeTaskRef(String(ref)));
      // addDependency self/duplicate/cycle-guards; a stale ref just no-ops.
      if (depId && depId !== nodeId) tracker.addDependency(depId, nodeId);
    }
  }
  // Model-authored task arrays are proposals, not scope authority. Reconcile
  // them against the approved spec and deterministically add every omitted
  // requirement before the graph can be executed.
  new TaskGenerator({
    taskTracker: tracker,
    verificationFromAcceptance: verificationFromAcceptanceEnabled(),
  }).ensureRequirementCoverage(spec, graph);
  for (const { nodeId } of created) attachCriteria(spec, tracker, graph, nodeId);
}

/** Tasks with no work in them yet. A split task counts by its parts. */
function unstartedTasks(graph: TaskGraph): Set<string> {
  const parts = new Map<string, TaskNode[]>();
  for (const node of graph.nodes.values()) {
    if (!node.parentId) continue;
    const siblings = parts.get(node.parentId);
    if (siblings) siblings.push(node);
    else parts.set(node.parentId, [node]);
  }
  const unstarted = (node: TaskNode): boolean =>
    parts.get(node.id)?.every(unstarted) ??
    (node.status === 'pending' || node.status === 'blocked');
  return new Set([...graph.nodes.values()].filter(unstarted).map((node) => node.id));
}

/**
 * Give a proposed task the criteria of the requirement it covers. The gate
 * reads them from the description, and a proposal seldom repeats them in that
 * form: such a task was completed with nothing checked. A requirement shared by
 * several tasks is left alone, since no single part has to satisfy all of it.
 */
function attachCriteria(
  spec: Specification,
  tracker: TaskTracker,
  graph: TaskGraph,
  nodeId: string,
): void {
  const node = graph.nodes.get(nodeId);
  const requirement = spec.requirements?.find((r) => r.id === node?.specRequirementId);
  const criteria = requirement?.acceptanceCriteria ?? [];
  if (!node || criteria.length === 0) return;
  const sharers = [...graph.nodes.values()].filter(
    (other) => other.specRequirementId === node.specRequirementId,
  );
  if (sharers.length > 1) return;
  if (!node.description.includes('**Acceptance Criteria:**')) {
    tracker.updateNode(nodeId, {
      description: `${node.description}${acceptanceCriteriaBlock(criteria)}`.trim(),
    });
  }
  const command = extractVerificationCommand(criteria);
  if (command && verificationFromAcceptanceEnabled()) {
    tracker.patchMetadata(nodeId, derivedVerification(command));
  }
}

const TASK_TYPES = ['feature', 'bugfix', 'refactor', 'docs', 'test', 'chore'] as const;
const TASK_PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;

/** Normalize a dependsOn reference (id / positional / title) for map lookup. */
function normalizeTaskRef(ref: string): string {
  return ref.trim().toLowerCase();
}

function addTaskToTracker(tracker: TaskTracker, task: Record<string, unknown>): TaskNode {
  const rawRequirementId = task.specRequirementId ?? task.requirementId;
  const specRequirementId =
    typeof rawRequirementId === 'string' && rawRequirementId.trim()
      ? rawRequirementId.trim()
      : undefined;
  return tracker.addNode({
    title: String(task.title),
    description: String(task.description ?? ''),
    type: (TASK_TYPES as readonly string[]).includes(String(task.type))
      ? (String(task.type) as (typeof TASK_TYPES)[number])
      : 'feature',
    priority: (TASK_PRIORITIES as readonly string[]).includes(String(task.priority))
      ? (String(task.priority) as (typeof TASK_PRIORITIES)[number])
      : 'medium',
    status: 'pending',
    estimateHours:
      Number.isFinite(Number(task.estimateHours)) && Number(task.estimateHours) > 0
        ? Number(task.estimateHours)
        : 2,
    tags: Array.isArray(task.tags) ? task.tags.map(String) : [],
    ...(specRequirementId ? { specRequirementId } : {}),
  });
}
