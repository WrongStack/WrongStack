import { LoomError } from '../errors.js';
import type { RunState } from '../journal/replay.js';
import { acquireLease, isProcessAlive, readLeaseOwner } from '../locks/pid-lease.js';
import { validateJsonSchema } from '../schema/json-schema.js';
import { isTerminal, type JsonSchema } from '../types.js';
import { type Driving, LoomEngineCore, type PendingApproval } from './runner-core.js';

export {
  type EngineOptions,
  LoomEngineCore,
  nodeWrites,
  type PendingApproval,
  type RunOutcome,
  type StartRequest,
} from './runner-core.js';

/**
 * The engine hosts use: the run driver plus what a person (or a host acting
 * for one) asks of a run: approve, retry, pause, list what waits.
 */
export class LoomEngine extends LoomEngineCore {
  /**
   * Record a decision for a waiting approval. Returns the root run to drive
   * next. `opts.approvalSeq` is a fence: when given, it must match the journal
   * seq of the approval the run is parked on, checked under the run's lease —
   * an answer written for an older request (the run moved on, or the approval
   * resolved) is refused instead of deciding whatever waits now.
   */
  async resolveApproval(
    runId: string,
    choice: string,
    by: string,
    opts: { approvalSeq?: number } = {},
  ): Promise<string> {
    const release = await acquireLease(this.opts.runs.lockFile(runId), this.opts.ownerId);
    try {
      const { meta, pipeline, state } = await this.load(runId);
      const waiting = state.waiting;
      if (!waiting)
        throw new LoomError('validation', `Run ${runId} is not waiting for an approval`);
      if (opts.approvalSeq !== undefined) {
        const events = await this.opts.runs.events(runId);
        const current = events.findLast((e) => e.type === 'approval.requested')?.seq;
        if (current !== opts.approvalSeq) {
          throw new LoomError(
            'stale-approval',
            `Approval ${opts.approvalSeq} is stale: run ${runId} waits on request ${current ?? 'gone'}`,
          );
        }
      }
      if (!waiting.options.includes(choice)) {
        throw new LoomError(
          'validation',
          `'${choice}' is not one of ${waiting.options.join(', ')}`,
        );
      }
      const run: Driving = {
        meta,
        pipeline,
        state,
        signal: new AbortController().signal,
        emitting: Promise.resolve(),
      };
      await this.decide(run, waiting, choice, by);
      await this.opts.runs.updateMeta(runId, { status: 'running' });
    } finally {
      await release();
    }
    return this.rootOf(runId);
  }

  async rootOf(runId: string): Promise<string> {
    let current = await this.opts.runs.readMeta(runId);
    for (let depth = 0; current.parent && depth < 32; depth += 1) {
      current = await this.opts.runs.readMeta(current.parent.runId);
    }
    return current.runId;
  }

  /** Approvals waiting for a person, across this project's runs. */
  async pendingApprovals(): Promise<PendingApproval[]> {
    const out: PendingApproval[] = [];
    for (const meta of await this.opts.runs.list()) {
      if (meta.status !== 'waiting') continue;
      const { state } = await this.load(meta.runId).catch(() => ({ state: null }));
      if (state?.waiting)
        out.push({ runId: meta.runId, pipelineId: meta.pipelineId, request: state.waiting });
    }
    return out;
  }

  /**
   * Reopen a failed or cancelled run at `node` (default: the node it failed
   * on, else the last node that ran). Earlier results, vars and loop counts
   * stay; the caller drives the run next. Child runs are not reopened: a
   * pipeline/map node that is retried starts fresh children.
   */
  async retry(runId: string, node: string | undefined, by: string): Promise<string> {
    const release = await acquireLease(this.opts.runs.lockFile(runId), this.opts.ownerId);
    try {
      const { meta, pipeline, state } = await this.load(runId);
      if (meta.parent) {
        throw new LoomError(
          'validation',
          `Run ${runId} is a child run; retry its parent ${meta.parent.runId}`,
        );
      }
      if (state.status !== 'failure' && state.status !== 'cancelled') {
        throw new LoomError(
          'validation',
          `Run ${runId} is ${state.status}; only failed or cancelled runs can be retried`,
        );
      }
      const target = node ?? retryTarget(state);
      if (!target || !pipeline.nodes[target]) {
        throw new LoomError(
          'validation',
          target
            ? `Pipeline ${meta.pipelineId} has no node '${target}'`
            : `Run ${runId} ran no node to retry`,
        );
      }
      const run: Driving = {
        meta,
        pipeline,
        state,
        signal: new AbortController().signal,
        emitting: Promise.resolve(),
      };
      await this.emit(run, { type: 'run.retried', node: target, by });
      // A cancel or pause requested for the run that ended is not for this reopened one.
      await this.opts.runs.clearControl(runId);
      await this.opts.runs.updateMeta(runId, { status: 'running', error: undefined });
      return target;
    } finally {
      await release();
    }
  }

  /**
   * Reopen a failed or cancelled run past `node` (default: the node it failed
   * on): the node counts as succeeded with `output`, which must satisfy the
   * node's `output` schema, and routing continues from it. Guards see
   * `<node>.ok` true and `<node>.output` as given.
   */
  async skip(
    runId: string,
    node: string | undefined,
    output: unknown,
    by: string,
  ): Promise<string> {
    const release = await acquireLease(this.opts.runs.lockFile(runId), this.opts.ownerId);
    try {
      const { meta, pipeline, state } = await this.load(runId);
      if (meta.parent) {
        throw new LoomError(
          'validation',
          `Run ${runId} is a child run; skip in its parent ${meta.parent.runId}`,
        );
      }
      if (state.status !== 'failure' && state.status !== 'cancelled') {
        throw new LoomError(
          'validation',
          `Run ${runId} is ${state.status}; only failed or cancelled runs can skip a node`,
        );
      }
      const target = node ?? retryTarget(state);
      const def = target ? pipeline.nodes[target] : undefined;
      if (!target || !def) {
        throw new LoomError(
          'validation',
          target
            ? `Pipeline ${meta.pipelineId} has no node '${target}'`
            : `Run ${runId} ran no node to skip`,
        );
      }
      const schema = 'output' in def ? (def.output as JsonSchema | undefined) : undefined;
      if (schema) {
        const problems = validateJsonSchema(output, schema);
        if (problems.length) {
          throw new LoomError(
            'output-schema',
            `The value does not match ${target}'s output schema: ${problems.join('; ')}`,
          );
        }
      }
      const at = new Date().toISOString();
      const previous = state.nodes[target];
      const run: Driving = {
        meta,
        pipeline,
        state,
        signal: new AbortController().signal,
        emitting: Promise.resolve(),
      };
      await this.emit(run, {
        type: 'run.skipped',
        node: target,
        result: {
          ok: true,
          output,
          attempt: Math.max(state.attempts[target] ?? 0, previous?.attempt ?? 0) + 1,
          startedAt: at,
          finishedAt: at,
        },
        by,
      });
      await this.opts.runs.clearControl(runId);
      await this.opts.runs.updateMeta(runId, { status: 'running', error: undefined });
      return target;
    } finally {
      await release();
    }
  }

  /** Ask the process driving `runId` to pause it (resumable). False when nothing drives it. */
  async requestPause(runId: string): Promise<boolean> {
    const owner = await readLeaseOwner(this.opts.runs.lockFile(runId));
    if (!owner || !isProcessAlive(owner.pid)) return false;
    await this.opts.runs.requestControl(runId, 'pause');
    return true;
  }
}

/** The node a retry re-runs: the one that failed, else the last one that ran. */
function retryTarget(state: RunState): string | undefined {
  if (state.pendingRoute) return state.pendingRoute;
  if (state.current && !isTerminal(state.current)) return state.current;
  return state.finishedLog.at(-1)?.node;
}
