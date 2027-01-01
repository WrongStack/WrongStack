import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { RunMeta } from '@wrongstack/loom';
import {
  LOOM_FRAME_MAX_STRING,
  type LoomChatApprovalView,
  type LoomChatRunView,
  type LoomChatState,
} from '@wrongstack/webui-protocol';
import { AGENT_REQUEST_PREFIX, type LoomChatRunRecord, readChatFile } from './loom-chat-store.js';
import { readLoomChecks } from './loom-checks.js';
import type { LoomHost } from './loom-host.js';

/**
 * The chat view of a conversation's Loom runs: one bounded reading per run,
 * its approval (fenced by the journal seq), or its result. Shared by the
 * `loom.chat.*` routes and by the tailer, which pushes the same state to the
 * owning conversation when one of its runs moves.
 */

/** Longest log tail surfaced for a start child that failed. */
const MAX_FAILURE_TAIL = 2_000;
/** Most runs a conversation keeps (the store's cap); at it, older ones were cut. */
const MAX_RUNS_PER_SESSION = 50;

export async function chatStateFor(
  host: LoomHost,
  sessionId: string,
  token: string,
  file: string,
): Promise<LoomChatState> {
  const sessions = (await readChatFile(file)).sessions;
  const records = Object.hasOwn(sessions, sessionId) ? (sessions[sessionId] ?? []) : [];
  const runs: LoomChatRunView[] = [];
  for (const record of records) runs.push(await chatRunView(host, record));
  // The store keeps the newest runs; say so instead of letting old ones vanish.
  return {
    sessionId,
    token,
    runs,
    ...(records.length >= MAX_RUNS_PER_SESSION ? { truncated: true } : {}),
  };
}

/** One chat run's view: launch state, the engine's status, its approval or result. */
async function chatRunView(host: LoomHost, record: LoomChatRunRecord): Promise<LoomChatRunView> {
  const agent = record.requestId.startsWith(AGENT_REQUEST_PREFIX);
  const base = {
    runId: record.runId,
    ref: record.ref,
    startedBy: agent ? 'agent' : 'user',
    ...(agent && record.workRef ? { workRef: record.workRef } : {}),
  } as const;
  if (record.startError) return { ...base, status: 'start-failed', message: record.startError };
  const parts = await host.parts();
  const { runs } = parts;
  const meta = await runs.readMeta(record.runId).catch(() => null);
  if (!meta) {
    // The start child exited without creating the run: surface why in the list.
    const failed = await asyncStartFailure(host, record.runId);
    return failed
      ? { ...base, status: 'start-failed', message: failed }
      : { ...base, status: 'starting' };
  }
  const elapsedMs = elapsedMsOf(meta);
  const view: LoomChatRunView = {
    ...base,
    status: meta.status,
    startedAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    ...(meta.totals?.costUsd !== undefined ? { costUsd: meta.totals.costUsd } : {}),
    ...(elapsedMs !== undefined ? { elapsedMs } : {}),
  };
  if (meta.budget?.maxCostUsd !== undefined) view.maxCostUsd = meta.budget.maxCostUsd;
  if (meta.status === 'success' || meta.status === 'failure' || meta.status === 'cancelled') {
    // Missing history must not hide the run, or imply that zero checks ran.
    const evidence = await readLoomChecks(parts, meta).catch(() => undefined);
    if (evidence) Object.assign(view, evidence);
  }
  if (meta.status === 'failure' && meta.error) view.message = meta.error.message;
  if (meta.status === 'success') {
    // A run without a pipeline `output:` has no result to show.
    if (meta.output !== undefined && meta.output !== null) view.result = boundedText(meta.output);
    return view;
  }
  if (meta.status !== 'waiting') return view;
  const approval = await parkedApproval(host, meta);
  if (approval) view.approval = approval;
  return view;
}

/** Why the start child failed, when it exited without creating its run. */
async function asyncStartFailure(host: LoomHost, runId: string): Promise<string | undefined> {
  if (host.activeDrivers().includes(runId)) return undefined; // still driving
  const log = path.join(host.driversDir(), `${runId}.start.log`);
  const text = await fsp.readFile(log, 'utf8').catch(() => '');
  const tail = text
    .split('\n')
    .filter((line) => line.trim())
    .at(-1);
  if (tail === undefined) return undefined; // no log yet: the start is still coming up
  const line = tail.length > MAX_FAILURE_TAIL ? `${tail.slice(0, MAX_FAILURE_TAIL)}…` : tail;
  return `wstack loom start failed: ${line}`;
}

/** The approval a waiting run is parked on, fenced by the journal seq of its request. */
async function parkedApproval(
  host: LoomHost,
  meta: RunMeta,
): Promise<LoomChatApprovalView | undefined> {
  const { L, runs } = await host.parts();
  const pending = await L.pendingChatApproval(runs, meta);
  if (!pending) return undefined;
  const { node, message, options, expiresAt } = pending.request;
  return { seq: pending.seq, node, message, options, expiresAt };
}

/** Wall clock between the run's creation and last update, in ms. */
function elapsedMsOf(meta: RunMeta): number | undefined {
  const elapsed = Date.parse(meta.updatedAt) - Date.parse(meta.createdAt);
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : undefined;
}

/** The pipeline output as one bounded string, mirroring the frame cap. */
function boundedText(output: unknown): string {
  const text = typeof output === 'string' ? output : JSON.stringify(output ?? null);
  return text.length > LOOM_FRAME_MAX_STRING
    ? `${text.slice(0, LOOM_FRAME_MAX_STRING)}… (${text.length - LOOM_FRAME_MAX_STRING} more characters)`
    : text;
}
