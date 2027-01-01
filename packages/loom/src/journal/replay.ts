import type { PipelineDef } from '../types.js';
import type { ApprovalRequest, LoomEvent, NodeResult, RunStatus } from './events.js';

export interface OpenNode {
  node: string;
  attempt: number;
  pid?: number | undefined;
  outputFile?: string | undefined;
  sessionId?: string | undefined;
  /** Child runs a pipeline/map node started, by item index. */
  children?: Record<number, string> | undefined;
}

export interface RunState {
  status: RunStatus;
  vars: Record<string, unknown>;
  /** Latest result per node. */
  nodes: Record<string, NodeResult>;
  attempts: Record<string, number>;
  traversals: Record<number, number>;
  fingerprints: Record<number, string>;
  /** seq of the last traversal per loop edge; results after it belong to the current iteration. */
  lastTraversalSeq: Record<number, number>;
  finishedLog: { node: string; seq: number; result: NodeResult }[];
  /** Next node to run (or a terminal); null before the first node is chosen. */
  current: string | null;
  /** A node that started but never finished (the engine died, or is running now). */
  open: OpenNode | null;
  /** A node that finished but whose outgoing edge was not yet taken. */
  pendingRoute: string | null;
  costUsd: number;
  nodeRuns: number;
  seq: number;
  error?: { kind: string; message: string } | undefined;
  /** An approval this run is parked on. */
  waiting: ApprovalRequest | null;
  /** The pipeline output rendered at success. */
  output?: Record<string, unknown> | undefined;
}

export function initialState(pipeline: PipelineDef, vars: Record<string, unknown>): RunState {
  return {
    status: 'running',
    vars,
    nodes: {},
    attempts: {},
    traversals: {},
    fingerprints: {},
    lastTraversalSeq: {},
    finishedLog: [],
    current: pipeline.entry,
    open: null,
    pendingRoute: null,
    costUsd: 0,
    nodeRuns: 0,
    seq: 0,
    waiting: null,
  };
}

/** Apply one event. The engine uses the same function live and on resume. */
export function applyEvent(state: RunState, event: LoomEvent): RunState {
  state.seq = Math.max(state.seq, event.seq);
  switch (event.type) {
    case 'run.started':
    case 'run.resumed':
      break;
    case 'node.started':
      state.open = { node: event.node, attempt: event.attempt };
      state.attempts[event.node] = event.attempt;
      state.current = event.node;
      state.pendingRoute = null;
      break;
    case 'node.spawned':
      if (state.open && state.open.node === event.node && state.open.attempt === event.attempt) {
        state.open.pid = event.pid;
        state.open.outputFile = event.outputFile;
      }
      break;
    case 'node.session':
      if (state.open && state.open.node === event.node && state.open.attempt === event.attempt) {
        state.open.sessionId = event.sessionId;
      }
      break;
    case 'node.finished':
      state.nodes[event.node] = event.result;
      state.finishedLog.push({ node: event.node, seq: event.seq, result: event.result });
      state.open = null;
      state.pendingRoute = event.node;
      state.nodeRuns += 1;
      state.costUsd += event.result.usage?.costUsd ?? 0;
      break;
    case 'node.child':
      if (state.open && state.open.node === event.node && state.open.attempt === event.attempt) {
        state.open.children = { ...(state.open.children ?? {}), [event.index]: event.childRunId };
      }
      break;
    case 'approval.requested':
      state.waiting = event.request;
      break;
    case 'approval.resolved':
      state.waiting = null;
      break;
    case 'vars.set':
      state.vars = { ...state.vars, ...event.vars };
      break;
    case 'edge.taken':
      state.pendingRoute = null;
      state.current = event.to;
      if (event.edge !== null && event.traversals !== undefined) {
        state.traversals[event.edge] = event.traversals;
        state.lastTraversalSeq[event.edge] = event.seq;
        if (event.fingerprint) state.fingerprints[event.edge] = event.fingerprint;
      }
      break;
    case 'run.retried':
      state.status = 'running';
      state.error = undefined;
      state.output = undefined;
      state.open = null;
      state.waiting = null;
      state.pendingRoute = null;
      state.current = event.node;
      break;
    case 'run.skipped':
      state.status = 'running';
      state.error = undefined;
      state.output = undefined;
      state.open = null;
      state.waiting = null;
      state.current = event.node;
      state.nodes[event.node] = event.result;
      state.attempts[event.node] = Math.max(state.attempts[event.node] ?? 0, event.result.attempt);
      state.finishedLog.push({ node: event.node, seq: event.seq, result: event.result });
      state.pendingRoute = event.node;
      break;
    case 'run.finished':
      state.status = event.status;
      state.error = event.error;
      state.output = event.output;
      state.open = null;
      state.waiting = null;
      break;
  }
  return state;
}

export function replay(
  pipeline: PipelineDef,
  vars: Record<string, unknown>,
  events: readonly LoomEvent[],
): RunState {
  const state = initialState(pipeline, vars);
  for (const event of events) applyEvent(state, event);
  return state;
}
