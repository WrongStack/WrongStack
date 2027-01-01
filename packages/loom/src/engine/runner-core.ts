import * as path from 'node:path';
import { errorMessage, LoomError } from '../errors.js';
import { renderDeep } from '../expr/template.js';
import { contentHash } from '../fs-util.js';
import type {
  ApprovalRequest,
  LoomEvent,
  LoomEventInput,
  NodeResult,
  RunMeta,
  RunStatus,
} from '../journal/events.js';
import { applyEvent, type RunState, replay } from '../journal/replay.js';
import { type RunControl, RunStore } from '../journal/run-store.js';
import { formatRef, type LoomLibrary } from '../library/library.js';
import { acquireLease, type Release, waitForLease } from '../locks/pid-lease.js';
import type { LoomPorts } from '../ports.js';
import { hasErrors } from '../schema/validate.js';
import {
  isTerminal,
  type LibraryRef,
  type LibraryTier,
  type NodeDef,
  type PipelineDef,
  TERMINAL_SUCCESS,
} from '../types.js';
import { agentOutcome } from './nodes/agent.js';
import type { ChildOutcome, NodeContext, NodeOutcome } from './nodes/context.js';
import { runNode } from './nodes/dispatch.js';
import { decideRoute } from './route.js';
import { childLimits, runBudget } from './run-budget.js';
import { buildScope, resolveInputs } from './scope.js';

export interface EngineOptions {
  library: LoomLibrary;
  runs: RunStore;
  ports: LoomPorts;
  projectRoot: string;
  /** `<projectState>/loom`: holds the project-wide write lock. */
  stateRoot: string;
  /** Who drives runs, for lock diagnostics (e.g. `cli:<pid>`). */
  ownerId: string;
  onEvent?: ((runId: string, event: LoomEvent) => void) | undefined;
  /** Live child events (stream-json lines) for run views. */
  onProgress?: ((runId: string, node: string, event: Record<string, unknown>) => void) | undefined;
  onNotice?: ((runId: string, message: string) => void) | undefined;
  /** Poll interval while waiting for an orphaned child or a lock. */
  pollMs?: number | undefined;
}

export interface StartRequest {
  /** Library ref (`tier:id` or id), or inline text with a label. */
  pipeline: { ref: string; expectedRevision?: string } | { text: string; label: string };
  inputs: Record<string, unknown>;
  trigger?:
    | {
        kind: string;
        detail?: string | undefined;
        /** The armed trigger (`tier:id#index`) that started the run. */
        key?: string | undefined;
      }
    | undefined;
  limits?: RunMeta['budget'];
  /** Pre-chosen run id (child runs journal theirs before creating the run). */
  runId?: string | undefined;
  parent?: RunMeta['parent'];
  subject?: RunMeta['subject'];
  /** Tier the reference is resolved from (bundled/user refs never resolve into project). */
  fromTier?: LibraryTier | undefined;
}

export interface RunOutcome {
  runId: string;
  status: RunStatus;
  error?: { kind: string; message: string } | undefined;
  state: RunState;
}

export interface PendingApproval {
  runId: string;
  pipelineId: string;
  request: ApprovalRequest;
}

/** Writes are on by default for agents (they edit the tree), off for everything else. */
export function nodeWrites(node: NodeDef): boolean {
  if (node.writes !== undefined) return node.writes;
  return node.type === 'agent';
}

/** `vars:` initial values may use `{{ inputs.* }}`; rendered the same way on every replay. */
function initialVars(pipeline: PipelineDef, meta: RunMeta): Record<string, unknown> {
  return renderDeep(structuredClone(pipeline.vars), { inputs: meta.inputs, vars: {} }) as Record<
    string,
    unknown
  >;
}

function onErrorOf(node: NodeDef): 'fail' | 'continue' {
  return node.onError ?? (node.type === 'check' ? 'continue' : 'fail');
}

/** Nodes that resume their own attempt (children, approvals) instead of starting a new one. */
const REENTRANT = new Set(['approval', 'pipeline', 'map']);

/** How often a driver checks for a cancel or pause request. */
const CONTROL_POLL_MS = 500;

export interface Driving {
  meta: RunMeta;
  pipeline: PipelineDef;
  state: RunState;
  signal: AbortSignal;
  /** Serialises journal appends: concurrent map children share one run's journal. */
  emitting: Promise<unknown>;
}

/** The run driver; {@link LoomEngine} adds the operations people trigger. */
export class LoomEngineCore {
  constructor(protected readonly opts: EngineOptions) {}

  protected now(): Date {
    return this.opts.ports.now?.() ?? new Date();
  }

  /** Create a run (validated, inputs resolved) without driving it. */
  async create(request: StartRequest): Promise<RunMeta> {
    const { library } = this.opts;
    let text: string;
    let ref: LibraryRef | null = null;
    let label: string;
    if ('ref' in request.pipeline) {
      const item = await library.read('pipeline', request.pipeline.ref, request.fromTier, {
        forRun: true,
      });
      const expected = request.pipeline.expectedRevision;
      if (expected !== undefined && expected !== item.hash) {
        throw new LoomError(
          'validation',
          'The pipeline changed. Inspect it again before starting.',
        );
      }
      text = item.text;
      ref = item.ref;
      label = formatRef(item.ref);
    } else {
      text = request.pipeline.text;
      label = request.pipeline.label;
    }
    const { pipeline, issues } = library.parsePipelineText(text, label);
    if (hasErrors(issues)) throw new LoomError('validation', `${label} has errors`, issues);
    const inputs = resolveInputs(pipeline, request.inputs);
    const at = this.now().toISOString();
    const meta: RunMeta = {
      runId: request.runId ?? RunStore.newRunId(this.now()),
      pipelineId: pipeline.id,
      pipelineRef: ref,
      revision: contentHash(text),
      pipelineText: text,
      budget: runBudget(pipeline.budget, request.limits),
      // A pipeline outside the library is the user's own file: it resolves like the user tier.
      tier: ref?.tier ?? 'user',
      projectRoot: this.opts.projectRoot,
      inputs,
      trigger: request.trigger ?? { kind: 'manual' },
      status: 'running',
      createdAt: at,
      updatedAt: at,
      ...(request.parent ? { parent: request.parent } : {}),
      ...(request.subject ? { subject: request.subject } : {}),
    };
    await this.opts.runs.create(meta);
    return meta;
  }

  async start(request: StartRequest, signal: AbortSignal): Promise<RunOutcome> {
    const meta = await this.create(request);
    return this.drive(meta.runId, signal);
  }

  protected async load(
    runId: string,
  ): Promise<{ meta: RunMeta; pipeline: PipelineDef; state: RunState }> {
    const { runs } = this.opts;
    const meta = await runs.readMeta(runId);
    const { pipeline } = this.opts.library.parsePipelineText(meta.pipelineText, meta.pipelineId);
    if (meta.budget) pipeline.budget = meta.budget;
    await runs.repairTail(runId);
    const state = replay(pipeline, initialVars(pipeline, meta), await runs.events(runId));
    return { meta, pipeline, state };
  }

  /** Drive (or resume) a run until it ends, parks on an approval, or the signal aborts. */
  async drive(runId: string, signal: AbortSignal): Promise<RunOutcome> {
    const release = await acquireLease(this.opts.runs.lockFile(runId), this.opts.ownerId);
    try {
      const { meta, pipeline, state } = await this.load(runId);
      if (state.status !== 'running')
        return { runId, status: state.status, error: state.error, state };
      const pending = await this.opts.runs.readControl(runId);
      await this.opts.runs.clearControl(runId);
      const control = new AbortController();
      const onOuter = () => control.abort();
      if (signal.aborted) control.abort();
      else signal.addEventListener('abort', onOuter, { once: true });
      const run: Driving = {
        meta,
        pipeline,
        state,
        signal: control.signal,
        emitting: Promise.resolve(),
      };
      let poll: ReturnType<typeof setInterval> | undefined;
      try {
        // A cancel asked for while nobody drove the run applies now; a stale pause does not.
        if (pending === 'cancel') return await this.cancelHeld(run, 'Cancelled on request');
        let requested: RunControl | null = null;
        poll = setInterval(() => {
          void this.opts.runs
            .readControl(runId)
            .then((action) => {
              if (!action) return;
              if (!requested || (action === 'cancel' && requested !== 'cancel')) {
                requested = action;
                control.abort();
              }
            })
            .catch(() => undefined);
        }, CONTROL_POLL_MS);
        const outcome = await this.driveHeld(run);
        clearInterval(poll);
        const latest = await this.opts.runs.readControl(runId).catch(() => null);
        if (
          (outcome.status === 'interrupted' || outcome.status === 'waiting') &&
          (requested === 'cancel' || latest === 'cancel')
        ) {
          await this.opts.runs.clearControl(runId);
          return await this.cancelHeld(run, 'Cancelled on request');
        }
        if (outcome.status === 'interrupted' && (requested === 'pause' || latest === 'pause')) {
          await this.opts.runs.clearControl(runId);
        }
        return outcome;
      } finally {
        if (poll) clearInterval(poll);
        signal.removeEventListener('abort', onOuter);
      }
    } finally {
      await release();
    }
  }

  private async driveHeld(run: Driving): Promise<RunOutcome> {
    const { state } = run;
    if (state.waiting && !(await this.expireApproval(run))) return this.parked(run);
    if (state.seq === 0) await this.emit(run, { type: 'run.started', inputs: run.meta.inputs });
    else await this.emit(run, { type: 'run.resumed', owner: this.opts.ownerId });
    if (run.meta.status !== 'running')
      run.meta = await this.opts.runs.updateMeta(run.meta.runId, { status: 'running' });
    return this.loop(run);
  }

  /** Mark a run (and its open child runs) cancelled for good. Refuses while another engine drives it. */
  async cancel(
    runId: string,
    reason = 'Cancelled by the user',
  ): Promise<'cancelled' | 'requested' | 'not-running'> {
    let release: Release;
    try {
      release = await acquireLease(this.opts.runs.lockFile(runId), this.opts.ownerId);
    } catch (err) {
      if (!(err instanceof LoomError && err.kind === 'lease-busy')) throw err;
      // Another process drives it: ask that process to stop it.
      await this.opts.runs.requestControl(runId, 'cancel');
      return 'requested';
    }
    try {
      const { meta, pipeline, state } = await this.load(runId);
      if (state.status !== 'running') return 'not-running';
      const run: Driving = {
        meta,
        pipeline,
        state,
        signal: new AbortController().signal,
        emitting: Promise.resolve(),
      };
      await this.cancelHeld(run, reason);
      return 'cancelled';
    } finally {
      await release();
    }
  }

  /** Cancel a run whose lease this engine holds: stop its open node and children, then finish it. */
  private async cancelHeld(run: Driving, reason: string): Promise<RunOutcome> {
    const { state } = run;
    const runId = run.meta.runId;
    if (state.open?.pid && this.opts.ports.process.isAlive(state.open.pid))
      await this.opts.ports.process.kill(state.open.pid);
    for (const childId of Object.values(state.open?.children ?? {})) {
      const exists = await this.opts.runs.readMeta(childId).then(
        () => true,
        (err) => {
          if (err instanceof LoomError && err.kind === 'not-found') return false;
          throw err;
        },
      );
      if (!exists) continue;
      try {
        await this.cancel(childId, `Parent run ${runId} was cancelled`);
      } catch (err) {
        if (!(err instanceof LoomError && err.kind === 'not-found')) throw err;
      }
    }
    return this.finish(run, 'cancelled', { kind: 'cancelled', message: reason });
  }

  protected emit(run: Driving, input: LoomEventInput): Promise<LoomEvent> {
    const next = run.emitting.then(async () => {
      const event = { ...input, seq: run.state.seq + 1, at: this.now().toISOString() } as LoomEvent;
      await this.opts.runs.append(run.meta.runId, event);
      applyEvent(run.state, event);
      this.opts.onEvent?.(run.meta.runId, event);
      return event;
    });
    run.emitting = next.catch(() => undefined);
    return next;
  }

  private async finish(
    run: Driving,
    status: Exclude<RunStatus, 'running' | 'waiting'>,
    error?: { kind: string; message: string },
  ): Promise<RunOutcome> {
    let output: Record<string, unknown> | undefined;
    if (status === 'success' && run.pipeline.output) {
      try {
        output = renderDeep(run.pipeline.output, buildScope(run.meta, run.state)) as Record<
          string,
          unknown
        >;
      } catch (err) {
        status = 'failure';
        error = { kind: 'expression', message: `output: ${errorMessage(err)}` };
      }
    }
    await this.emit(run, {
      type: 'run.finished',
      status,
      ...(error ? { error } : {}),
      ...(output ? { output } : {}),
    });
    run.meta = await this.opts.runs.updateMeta(run.meta.runId, {
      status,
      error,
      ...(output ? { output } : {}),
      totals: { costUsd: run.state.costUsd, nodeRuns: run.state.nodeRuns },
    });
    return { runId: run.meta.runId, status, error, state: run.state };
  }

  private async pause(run: Driving, status: 'interrupted' | 'waiting'): Promise<RunOutcome> {
    run.meta = await this.opts.runs.updateMeta(run.meta.runId, {
      status,
      totals: { costUsd: run.state.costUsd, nodeRuns: run.state.nodeRuns },
    });
    return { runId: run.meta.runId, status, state: run.state };
  }

  private parked(run: Driving): Promise<RunOutcome> {
    return this.pause(run, 'waiting');
  }

  /** A timed-out approval decides itself (onTimeout) or fails its node. Returns true when it was decided. */
  private async expireApproval(run: Driving): Promise<boolean> {
    const waiting = run.state.waiting;
    if (!waiting?.expiresAt || Date.parse(waiting.expiresAt) > this.now().getTime()) return false;
    if (waiting.onTimeout) {
      await this.decide(run, waiting, waiting.onTimeout, 'timeout');
      return true;
    }
    await this.emit(run, {
      type: 'approval.resolved',
      node: waiting.node,
      attempt: waiting.attempt,
      choice: '',
      by: 'timeout',
    });
    await this.complete(run, waiting.node, waiting.attempt, this.now().toISOString(), {
      ok: false,
      output: { choice: null, by: 'timeout' },
      error: { kind: 'timeout', message: 'Nobody answered the approval in time' },
    });
    return true;
  }

  protected async decide(
    run: Driving,
    waiting: ApprovalRequest,
    choice: string,
    by: string,
  ): Promise<void> {
    await this.emit(run, {
      type: 'approval.resolved',
      node: waiting.node,
      attempt: waiting.attempt,
      choice,
      by,
    });
    await this.complete(run, waiting.node, waiting.attempt, this.now().toISOString(), {
      ok: true,
      output: { choice, by, message: waiting.message },
    });
  }

  private async loop(run: Driving): Promise<RunOutcome> {
    const { state, pipeline } = run;
    try {
      if (state.open) await this.recoverOpen(run);
      for (;;) {
        if (run.signal.aborted) return this.pause(run, 'interrupted');
        if (state.pendingRoute) {
          const outcome = await this.route(run, state.pendingRoute);
          if (outcome) return outcome;
          continue;
        }
        const current = state.current ?? pipeline.entry;
        if (isTerminal(current)) {
          return current === TERMINAL_SUCCESS
            ? this.finish(run, 'success')
            : this.finish(run, 'failure', {
                kind: 'node-failed',
                message: 'The pipeline reached end.failure',
              });
        }
        const budgetError = this.budgetError(run);
        if (budgetError) return this.finish(run, 'failure', budgetError);
        await this.execute(run, current, (state.attempts[current] ?? 0) + 1);
      }
    } catch (err) {
      if (err instanceof LoomError && err.kind === 'waiting') return this.parked(run);
      if (err instanceof LoomError && err.kind === 'cancelled')
        return this.pause(run, 'interrupted');
      if (run.signal.aborted) return this.pause(run, 'interrupted');
      const kind = err instanceof LoomError ? err.kind : 'internal';
      return this.finish(run, 'failure', { kind, message: errorMessage(err) });
    }
  }

  private budgetError(run: Driving): { kind: string; message: string } | null {
    const budget = run.pipeline.budget;
    if (!budget) return null;
    if (budget.maxCostUsd !== undefined && run.state.costUsd >= budget.maxCostUsd) {
      return {
        kind: 'budget',
        message: `Run cost $${run.state.costUsd.toFixed(4)} reached the $${budget.maxCostUsd} budget`,
      };
    }
    const elapsed = this.now().getTime() - Date.parse(run.meta.createdAt);
    if (budget.maxWallMs !== undefined && elapsed >= budget.maxWallMs) {
      return {
        kind: 'budget',
        message: `Run time ${elapsed} ms reached the ${budget.maxWallMs} ms budget`,
      };
    }
    return null;
  }

  private childOutcome(outcome: RunOutcome): ChildOutcome {
    return {
      runId: outcome.runId,
      status: outcome.status,
      output: outcome.state.output ?? null,
      vars: outcome.state.vars,
      costUsd: outcome.state.costUsd,
      ...(outcome.error ? { error: outcome.error } : {}),
    };
  }

  private nodeContext(
    run: Driving,
    id: string,
    attempt: number,
    resume?: { sessionId?: string | undefined },
  ): NodeContext {
    const node = run.pipeline.nodes[id] as NodeDef;
    const budget = run.pipeline.budget?.maxCostUsd;
    return {
      meta: run.meta,
      pipeline: run.pipeline,
      id,
      node,
      attempt,
      scope: buildScope(run.meta, run.state),
      library: this.opts.library,
      ports: this.opts.ports,
      signal: run.signal,
      file: (suffix) => this.opts.runs.nodeFile(run.meta.runId, id, attempt, suffix),
      remainingBudgetUsd:
        budget === undefined ? undefined : Math.max(0, budget - run.state.costUsd),
      ...(resume ? { resume } : {}),
      requestApproval: async (request) => {
        const pending = run.state.waiting;
        if (!pending || pending.node !== id || pending.attempt !== attempt) {
          await this.emit(run, {
            type: 'approval.requested',
            request: { ...request, node: id, attempt },
          });
          this.opts.onNotice?.(
            run.meta.runId,
            `Waiting for approval: wstack loom approve ${run.meta.runId} <${request.options.join('|')}>`,
          );
        }
        throw new LoomError('waiting', `Waiting for approval at '${id}'`);
      },
      children: {
        ensure: async (index, ref, inputs, itemCount = 1) => {
          const known = run.state.open?.children?.[index];
          if (known) {
            const exists = await this.opts.runs.readMeta(known).then(
              () => true,
              () => false,
            );
            if (exists) return known;
          }
          const childRunId = known ?? RunStore.newRunId(this.now());
          if (!known)
            await this.emit(run, { type: 'node.child', node: id, attempt, index, childRunId });
          await this.create({
            pipeline: { ref },
            inputs,
            runId: childRunId,
            limits: childLimits(
              run.pipeline.budget,
              run.state.costUsd,
              this.now().getTime() - Date.parse(run.meta.createdAt),
              itemCount,
            ),
            parent: { runId: run.meta.runId, node: id, attempt, index },
            fromTier: run.meta.tier,
            trigger: { kind: 'pipeline', detail: `${run.meta.runId}/${id}` },
          });
          return childRunId;
        },
        drive: async (childRunId) => this.childOutcome(await this.drive(childRunId, run.signal)),
      },
      spawned: async (pid, outputFile) => {
        await this.emit(run, { type: 'node.spawned', node: id, attempt, pid, outputFile });
      },
      session: async (sessionId) => {
        await this.emit(run, { type: 'node.session', node: id, attempt, sessionId });
      },
      progress: (event) => this.opts.onProgress?.(run.meta.runId, id, event),
    };
  }

  private async execute(
    run: Driving,
    id: string,
    attempt: number,
    resume?: { sessionId?: string | undefined },
    reenter = false,
  ): Promise<void> {
    const node = run.pipeline.nodes[id];
    if (!node) throw new LoomError('validation', `Unknown node '${id}'`);
    if (!reenter) {
      await this.emit(run, {
        type: 'node.started',
        node: id,
        attempt,
        ...(resume ? { resumedFrom: 'interrupted' } : {}),
      });
    }
    const ctx = this.nodeContext(run, id, attempt, resume);
    let releaseWrite: Release | null = null;
    const started = this.now().toISOString();
    let outcome: NodeOutcome;
    try {
      if (nodeWrites(node)) {
        releaseWrite = await waitForLease(
          path.join(this.opts.stateRoot, '.write.lock'),
          `${this.opts.ownerId}/${run.meta.runId}`,
          run.signal,
          {
            ...(this.opts.pollMs ? { pollMs: this.opts.pollMs } : {}),
            onWait: (holder) =>
              this.opts.onNotice?.(
                run.meta.runId,
                `Waiting for the project write lock (${holder})`,
              ),
          },
        );
      }
      outcome = await runNode(ctx);
    } catch (err) {
      if (err instanceof LoomError && (err.kind === 'cancelled' || err.kind === 'waiting'))
        throw err;
      if (run.signal.aborted) throw new LoomError('cancelled', 'Cancelled');
      outcome = {
        ok: false,
        output: null,
        error: {
          kind: err instanceof LoomError ? err.kind : 'internal',
          message: errorMessage(err),
        },
      };
    } finally {
      await releaseWrite?.();
    }
    if (run.signal.aborted) throw new LoomError('cancelled', 'Cancelled');
    await this.complete(run, id, attempt, started, outcome);
  }

  private async complete(
    run: Driving,
    id: string,
    attempt: number,
    startedAt: string,
    outcome: NodeOutcome,
  ): Promise<void> {
    const result: NodeResult = {
      ok: outcome.ok,
      output: outcome.output,
      ...(outcome.error ? { error: outcome.error } : {}),
      ...(outcome.usage ? { usage: outcome.usage } : {}),
      ...(outcome.sessionId ? { sessionId: outcome.sessionId } : {}),
      attempt,
      startedAt,
      finishedAt: this.now().toISOString(),
    };
    if (outcome.setVars)
      await this.emit(run, { type: 'vars.set', node: id, vars: outcome.setVars });
    await this.emit(run, { type: 'node.finished', node: id, result });
  }

  /** Returns an outcome when routing ends the run. */
  private async route(run: Driving, from: string): Promise<RunOutcome | null> {
    const node = run.pipeline.nodes[from] as NodeDef;
    const result = run.state.nodes[from];
    if (result && (result.error || !result.ok) && onErrorOf(node) === 'fail') {
      return this.finish(run, 'failure', {
        kind: result.error?.kind === 'output-schema' ? 'output-schema' : 'node-failed',
        message: result.error
          ? `Node '${from}' failed (${result.error.kind}): ${result.error.message}`
          : `Node '${from}' failed`,
      });
    }
    const scope = buildScope(run.meta, run.state);
    const tree = this.opts.ports.treeFingerprint;
    const decision = await decideRoute(run.pipeline, run.state, from, scope, () =>
      tree ? tree(run.meta.projectRoot) : Promise.resolve(''),
    );
    await this.emit(run, {
      type: 'edge.taken',
      from,
      to: decision.to,
      edge: decision.edge,
      reason: decision.reason,
      ...(decision.traversals !== undefined ? { traversals: decision.traversals } : {}),
      ...(decision.fingerprint ? { fingerprint: decision.fingerprint } : {}),
    });
    if (decision.failure) return this.finish(run, 'failure', decision.failure);
    return null;
  }

  /** A node was running when the previous engine stopped (design §7.1). */
  private async recoverOpen(run: Driving): Promise<void> {
    const open = run.state.open;
    if (!open) return;
    const node = run.pipeline.nodes[open.node];
    if (!node)
      throw new LoomError('validation', `Interrupted node '${open.node}' no longer exists`);
    if (REENTRANT.has(node.type)) {
      // Children and approvals carry their own durable state: continue the same attempt.
      await this.execute(run, open.node, open.attempt, undefined, true);
      return;
    }
    const proc = this.opts.ports.process;
    if (open.pid && proc.isAlive(open.pid)) {
      if (run.pipeline.resume.orphan === 'kill') {
        this.opts.onNotice?.(
          run.meta.runId,
          `Stopping the orphaned '${open.node}' process (pid ${open.pid})`,
        );
        await proc.kill(open.pid);
      } else {
        this.opts.onNotice?.(
          run.meta.runId,
          `Waiting for the orphaned '${open.node}' process (pid ${open.pid}) to finish`,
        );
        while (proc.isAlive(open.pid)) {
          if (run.signal.aborted)
            throw new LoomError('cancelled', 'Cancelled while waiting for an orphaned process');
          await new Promise<void>((resolve) => {
            if (run.signal.aborted) {
              resolve();
              return;
            }
            const onAbort = () => {
              clearTimeout(timer);
              resolve();
            };
            const timer = setTimeout(() => {
              run.signal.removeEventListener('abort', onAbort);
              resolve();
            }, this.opts.pollMs ?? 2_000);
            run.signal.addEventListener('abort', onAbort, { once: true });
          });
        }
      }
    }
    const isAgent = node.type === 'agent' || node.type === 'llm';
    if (isAgent && open.outputFile) {
      const collected = await this.opts.ports.agent.collect(open.outputFile);
      if (collected && collected.status !== 'cancelled') {
        this.opts.onNotice?.(
          run.meta.runId,
          `Collected the result of the interrupted '${open.node}' run`,
        );
        await this.complete(
          run,
          open.node,
          open.attempt,
          this.now().toISOString(),
          agentOutcome(collected, node.output),
        );
        return;
      }
    }
    const sessionId = isAgent
      ? (open.sessionId ??
        (open.outputFile ? await this.opts.ports.agent.sessionIdFrom(open.outputFile) : undefined))
      : undefined;
    this.opts.onNotice?.(run.meta.runId, `Re-running interrupted node '${open.node}'`);
    await this.execute(run, open.node, open.attempt + 1, isAgent ? { sessionId } : undefined);
  }
}
