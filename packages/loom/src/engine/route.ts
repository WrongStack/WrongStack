import { LoomError } from '../errors.js';
import { evaluateSource, truthy } from '../expr/eval.js';
import { renderTemplate } from '../expr/template.js';
import { contentHash, stableStringify } from '../fs-util.js';
import type { RunState } from '../journal/replay.js';
import { type PipelineDef, TERMINAL_FAILURE, TERMINAL_SUCCESS } from '../types.js';

export interface RouteDecision {
  to: string;
  edge: number | null;
  reason: 'guard' | 'default-end' | 'loop-exhausted' | 'loop-stalled';
  traversals?: number | undefined;
  fingerprint?: string | undefined;
  /** Set when the decision ends the run as a failure for a loop reason. */
  failure?: { kind: string; message: string } | undefined;
}

/** Node types whose outputs describe progress (set/switch outputs are bookkeeping). */
const PROGRESS_TYPES = new Set(['agent', 'llm', 'check']);

/** Pick the outgoing edge of `from`: first guard that matches, in declaration order. */
export function chooseEdge(
  pipeline: PipelineDef,
  from: string,
  scope: Record<string, unknown>,
): number | null {
  const indexes = pipeline.edges.flatMap((edge, i) => (edge.from === from ? [i] : []));
  if (indexes.length === 0) return null;
  for (const i of indexes) {
    const edge = pipeline.edges[i];
    if (!edge) continue;
    if (edge.when === undefined || edge.when === 'else') return i;
    let value: unknown;
    try {
      value = evaluateSource(edge.when, scope);
    } catch (err) {
      throw new LoomError(
        'expression',
        `edges[${i}] (${from} -> ${edge.to}): ${(err as Error).message}`,
      );
    }
    if (truthy(value)) return i;
  }
  throw new LoomError('no-route', `No edge from '${from}' matched; add an \`else\` edge`);
}

function loopMax(max: number | string, scope: Record<string, unknown>, edge: number): number {
  const value = typeof max === 'number' ? max : Number(renderTemplate(max, scope));
  if (!Number.isInteger(value) || value < 0) {
    throw new LoomError(
      'validation',
      `edges[${edge}].loop.max resolved to ${JSON.stringify(value)}, not a non-negative integer`,
    );
  }
  return value;
}

/** What happened since the previous traversal of this loop edge, as a hash. */
export function iterationFingerprint(
  pipeline: PipelineDef,
  state: RunState,
  edge: number,
  tree: string,
): string {
  const since = state.lastTraversalSeq[edge] ?? 0;
  const parts = state.finishedLog
    .filter(
      (entry) => entry.seq > since && PROGRESS_TYPES.has(pipeline.nodes[entry.node]?.type ?? ''),
    )
    .map((entry) => ({
      node: entry.node,
      ok: entry.result.ok,
      output: entry.result.output,
      error: entry.result.error?.kind ?? null,
    }));
  return contentHash(stableStringify({ parts, tree }));
}

export async function decideRoute(
  pipeline: PipelineDef,
  state: RunState,
  from: string,
  scope: Record<string, unknown>,
  treeFingerprint: () => Promise<string>,
): Promise<RouteDecision> {
  const index = chooseEdge(pipeline, from, scope);
  if (index === null) return { to: TERMINAL_SUCCESS, edge: null, reason: 'default-end' };
  const edge = pipeline.edges[index];
  if (!edge) throw new LoomError('no-route', `Edge ${index} vanished`);
  if (!edge.loop) return { to: edge.to, edge: index, reason: 'guard' };

  const traversals = (state.traversals[index] ?? 0) + 1;
  const max = loopMax(edge.loop.max, scope, index);
  if (traversals > max) {
    const to = edge.loop.onExhausted ?? TERMINAL_FAILURE;
    return {
      to,
      edge: index,
      reason: 'loop-exhausted',
      traversals: traversals - 1,
      ...(to === TERMINAL_FAILURE
        ? {
            failure: {
              kind: 'loop-exhausted',
              message: `Loop ${from} -> ${edge.to} ran ${max} time(s) without succeeding`,
            },
          }
        : {}),
    };
  }
  const fingerprint = iterationFingerprint(pipeline, state, index, await treeFingerprint());
  if (state.fingerprints[index] === fingerprint) {
    const to = edge.loop.onStall ?? TERMINAL_FAILURE;
    return {
      to,
      edge: index,
      reason: 'loop-stalled',
      traversals: traversals - 1,
      fingerprint,
      ...(to === TERMINAL_FAILURE
        ? {
            failure: {
              kind: 'stalled',
              message: `Loop ${from} -> ${edge.to} made no progress: two rounds ended identically`,
            },
          }
        : {}),
    };
  }
  return { to: edge.to, edge: index, reason: 'guard', traversals, fingerprint };
}
