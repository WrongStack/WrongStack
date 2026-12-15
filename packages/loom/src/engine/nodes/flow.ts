import { LoomError } from '../../errors.js';
import { renderDeep, renderTemplate, renderText } from '../../expr/template.js';
import type { ApprovalNodeDef, MapNodeDef, PipelineNodeDef } from '../../types.js';
import type { ChildOutcome, NodeContext, NodeOutcome } from './context.js';

const DEFAULT_APPROVAL_OPTIONS = ['approve', 'reject'];

/** Parks the run; the decision arrives later through `LoomEngine.resolveApproval`. */
export async function runApprovalNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as ApprovalNodeDef;
  const now = (ctx.ports.now?.() ?? new Date()).getTime();
  return ctx.requestApproval({
    message: renderText(node.message, ctx.scope),
    options: node.options ?? DEFAULT_APPROVAL_OPTIONS,
    ...(node.timeoutMs ? { expiresAt: new Date(now + node.timeoutMs).toISOString() } : {}),
    ...(node.onTimeout ? { onTimeout: node.onTimeout } : {}),
  });
}

function childResult(outcome: ChildOutcome): Record<string, unknown> {
  return {
    runId: outcome.runId,
    status: outcome.status,
    output: outcome.output,
    vars: outcome.vars,
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}

/** Waiting or interrupted children stop the parent the same way. */
function rethrowPause(outcome: ChildOutcome): void {
  if (outcome.status === 'waiting') {
    throw new LoomError('waiting', `Child run ${outcome.runId} is waiting for approval`);
  }
  if (outcome.status === 'interrupted') throw new LoomError('cancelled', 'Interrupted');
}

export async function runPipelineNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as PipelineNodeDef;
  const childId = await ctx.children.ensure(
    0,
    renderText(node.ref, ctx.scope),
    renderDeep(node.with ?? {}, ctx.scope) as Record<string, unknown>,
  );
  const outcome = await ctx.children.drive(childId);
  rethrowPause(outcome);
  const output = childResult(outcome);
  const usage = outcome.costUsd ? { costUsd: outcome.costUsd } : undefined;
  if (outcome.status === 'success') return { ok: true, output, usage };
  return {
    ok: false,
    usage,
    output,
    error: {
      kind: 'child-failed',
      message: `Child run ${outcome.runId} ended ${outcome.status}${outcome.error ? `: ${outcome.error.message}` : ''}`,
    },
  };
}

export async function runMapNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as MapNodeDef;
  const items = renderTemplate(node.items, ctx.scope);
  if (!Array.isArray(items)) {
    throw new LoomError(
      'validation',
      `map '${ctx.id}': items resolved to ${typeof items}, not a list`,
    );
  }
  const ref = renderText(node.pipeline, ctx.scope);
  const concurrency = node.concurrency ?? 1;
  const results: (ChildOutcome | undefined)[] = new Array(items.length);
  let next = 0;
  let pause: unknown;

  const worker = async (): Promise<void> => {
    while (next < items.length && pause === undefined) {
      const index = next;
      next += 1;
      const scope = { ...ctx.scope, item: items[index], index };
      try {
        const childId = await ctx.children.ensure(
          index,
          ref,
          renderDeep(node.with ?? {}, scope) as Record<string, unknown>,
          items.length,
        );
        const outcome = await ctx.children.drive(childId);
        results[index] = outcome;
        rethrowPause(outcome);
      } catch (err) {
        // A child that cannot start stops the map like a pause does: no new child
        // starts, and the error surfaces once the children in flight have ended.
        // Cancellation/abort must win over a sibling that merely parked as waiting.
        const prev: unknown = pause;
        if (
          prev === undefined ||
          (prev instanceof LoomError &&
            prev.kind === 'waiting' &&
            err instanceof LoomError &&
            err.kind === 'cancelled')
        ) {
          pause = err;
        }
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, worker),
  );
  if (pause !== undefined) {
    if (ctx.signal.aborted && pause instanceof LoomError && pause.kind === 'waiting') {
      throw new LoomError('cancelled', 'Cancelled');
    }
    throw pause;
  }

  const output = results.map((r) => (r ? childResult(r) : null));
  const failed = results.filter((r) => r && r.status !== 'success');
  const costUsd = results.reduce((sum, r) => sum + (r?.costUsd ?? 0), 0);
  const usage = costUsd ? { costUsd } : undefined;
  if (failed.length === 0) return { ok: true, output, usage };
  return {
    ok: false,
    usage,
    output,
    error: {
      kind: 'child-failed',
      message: `${failed.length} of ${items.length} child run(s) did not succeed`,
    },
  };
}
