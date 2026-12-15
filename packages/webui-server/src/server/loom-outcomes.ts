import * as path from 'node:path';
import { chatScope, inChatScope, type RunMeta } from '@wrongstack/loom';
import type { LoomParts } from './loom-agent-views.js';
import type { LoomChatRunRecord } from './loom-chat-store.js';
import { checkAttempts } from './loom-checks.js';
import { isLoomRunId } from './loom-host.js';
import { isRecord } from './ws-validation-common.js';

export async function ownedRun(parts: LoomParts, record: LoomChatRunRecord): Promise<RunMeta> {
  const meta = await parts.runs.readMeta(record.runId);
  if (!inChatScope(meta, chatScope(record.sessionId)) || meta.runId !== record.runId)
    throw new Error('Run does not belong to this conversation.');
  return meta;
}

/** Keep raw command values private. Only a fresh match against the project planner
 * can turn an observed invocation into a reusable check. */
export async function runEvidence(
  parts: LoomParts,
  record: LoomChatRunRecord,
  projectRoot: string,
  signal: AbortSignal,
) {
  const meta = await ownedRun(parts, record);
  signal.throwIfAborted();
  if (
    meta.parent ||
    path.resolve(meta.projectRoot) !== path.resolve(projectRoot) ||
    !meta.pipelineRef ||
    parts.L.formatRef(meta.pipelineRef) !== record.ref ||
    !/^(bundled|project|user):[a-z0-9][a-z0-9._-]{0,63}$/.test(record.ref) ||
    parts.L.pipelineRevision(meta.pipelineText) !== meta.revision
  )
    throw new Error('Cannot attribute this run to the requested workflow.');
  if (meta.status !== 'success' && meta.status !== 'failure' && meta.status !== 'cancelled') return;
  const { pipeline, issues } = parts.library.parsePipelineText(meta.pipelineText, meta.pipelineId);
  const events = await parts.runs.events(meta.runId);
  signal.throwIfAborted();
  const end = events.at(-1);
  if (
    parts.L.hasErrors(issues) ||
    events[0]?.type !== 'run.started' ||
    end?.type !== 'run.finished' ||
    end.status !== meta.status ||
    events.some((event, i) => event.seq !== i + 1)
  )
    throw new Error('Incomplete Loom journal.');
  const attempts = checkAttempts(pipeline, events);
  const finalChecks = new Map(attempts.map((check) => [check.step, check]));
  const passed = attempts.filter((check) => check.outcome === 'passed' && check.exitCode === 0);
  const failed = attempts.filter((check) => check.outcome === 'failed');
  const skipped = attempts.filter((check) => check.outcome === 'skipped');
  const skippedStep = events.some((event) => event.type === 'run.skipped');
  const clean =
    meta.status === 'success' &&
    !skippedStep &&
    attempts.length > 0 &&
    passed.length === attempts.length;
  const recovered =
    meta.status === 'success' &&
    !skippedStep &&
    failed.length > 0 &&
    [...finalChecks.values()].every((check) => check.outcome === 'passed' && check.exitCode === 0);
  const commands = new Set<string>();
  if (clean) {
    for (const event of events) {
      if (event.type !== 'node.finished') continue;
      const node = pipeline.nodes[event.node];
      const output = event.result.output;
      if (
        node?.type === 'check' &&
        !node.cwd &&
        !node.env &&
        isRecord(output) &&
        output['timedOut'] === false &&
        typeof output['command'] === 'string'
      )
        commands.add(output['command']);
    }
  }
  return {
    ref: record.ref,
    revision: meta.revision,
    manifest: record.checkManifestHash,
    status: meta.status,
    clean,
    recovered,
    commands,
    passed: passed.length,
    failed: failed.length,
    skipped: skipped.length,
    noChecks: !attempts.length,
    approvals: events.filter((e) => e.type === 'approval.requested').length,
    retries: events.filter((e) => e.type === 'run.retried').length,
    cost: meta.totals?.costUsd,
    elapsed: Date.parse(meta.updatedAt) - Date.parse(meta.createdAt),
  };
}

type Evidence = NonNullable<Awaited<ReturnType<typeof runEvidence>>>;

function summarize(group: Evidence[]) {
  const sum = (get: (run: Evidence) => number) => group.reduce((total, run) => total + get(run), 0);
  const elapsed = group.filter((run) => Number.isFinite(run.elapsed) && run.elapsed >= 0);
  const costs = group.flatMap(({ cost }) =>
    typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? [cost] : [],
  );
  const cleanRuns = group.filter((run) => run.clean).length;
  const recordedCostUsd = costs.reduce((total, cost) => total + cost, 0);
  return {
    ref: group[0]?.ref,
    revision: group[0]?.revision,
    runs: group.length,
    succeeded: group.filter((run) => run.status === 'success').length,
    failed: group.filter((run) => run.status === 'failure').length,
    cancelled: group.filter((run) => run.status === 'cancelled').length,
    cleanRuns,
    recoveredRuns: group.filter((run) => run.recovered).length,
    noChecks: group.filter((run) => run.noChecks).length,
    passedAttempts: sum((run) => run.passed),
    failedAttempts: sum((run) => run.failed),
    skippedAttempts: sum((run) => run.skipped),
    approvalRequests: sum((run) => run.approvals),
    retries: sum((run) => run.retries),
    recordedCostUsd: costs.length ? recordedCostUsd : null,
    runsWithCost: costs.length,
    costPerCleanRunUsd:
      cleanRuns && costs.length === group.length ? recordedCostUsd / cleanRuns : null,
    meanElapsedMs: elapsed.length
      ? Math.round(elapsed.reduce((total, run) => total + run.elapsed, 0) / elapsed.length)
      : null,
  };
}

/** Never enumerate the project run store. The agent's existing receipts bound
 * both access and I/O. Count a reopened run once, at its latest disposition. */
export async function conversationEvidence(
  parts: LoomParts,
  records: LoomChatRunRecord[],
  projectRoot: string,
  ref: string | undefined,
  signal: AbortSignal,
) {
  const seen = new Set<string>();
  const groups = new Map<string, Evidence[]>();
  let unfinished = 0,
    unavailable = 0,
    startFailures = 0;
  for (const record of records.slice(-50).reverse()) {
    signal.throwIfAborted();
    if ((ref && record.ref !== ref) || !isLoomRunId(record.runId) || seen.has(record.runId))
      continue;
    seen.add(record.runId);
    if (record.startError) {
      startFailures++;
      continue;
    }
    try {
      const run = await runEvidence(parts, record, projectRoot, signal);
      if (!run) {
        unfinished++;
        continue;
      }
      const key = `${run.ref}@${run.revision}`;
      const group = groups.get(key) ?? [];
      group.push(run);
      groups.set(key, group);
    } catch {
      signal.throwIfAborted();
      unavailable++;
    }
  }
  const workflows = [...groups.values()].map(summarize);
  return {
    groups,
    report: {
      scope: 'Recent agent runs in this conversation. Direct checks only; not task completion.',
      unfinished,
      unavailable,
      startFailures,
      workflows: workflows.slice(0, 15),
      omittedGroups: Math.max(0, groups.size - 15),
      next: 'Filter by ref for one workflow. For repeated clean project checks, use loom_propose to preview a reusable gate.',
    },
  };
}
