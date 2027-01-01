import {
  applyLoomEvent,
  type LoomInputView,
  type LoomPipelineView,
  type LoomRunActionResult,
  type LoomRunSummary,
  type LoomRunView,
  type LoomState,
  loomRunViewOf,
  type ProtocolEnvelope,
  parseLoomPipeline,
  parseLoomRunAction,
  parseLoomRunEvent,
  parseLoomRunSnapshot,
  parseLoomState,
} from '@wrongstack/webui-protocol';

/**
 * What the Pipelines dialog knows about Loom: the project's library, runs and
 * approvals (`loom.state`), the pipelines it opened, and a live view of every
 * run it opened (a snapshot, then the journal lines as they arrive). Pure, so
 * the folding is tested without a socket.
 */
export interface LoomViewState {
  state: LoomState | null;
  pipelines: Record<string, LoomPipelineView>;
  runs: Record<string, { summary: LoomRunSummary; view: LoomRunView; order: string[] }>;
  lastAction: LoomRunActionResult | null;
  error: string;
}

export const EMPTY_LOOM_VIEW: LoomViewState = {
  state: null,
  pipelines: {},
  runs: {},
  lastAction: null,
  error: '',
};

export const LOOM_FRAMES: ReadonlySet<string> = new Set([
  'loom.state',
  'loom.pipeline',
  'loom.run.snapshot',
  'loom.run.event',
  'loom.run.action',
  'loom.error',
]);

export function reduceLoomFrame(view: LoomViewState, frame: ProtocolEnvelope): LoomViewState {
  switch (frame.type) {
    case 'loom.state':
      return { ...view, state: parseLoomState(frame.payload) };
    case 'loom.pipeline': {
      const pipeline = parseLoomPipeline(frame.payload);
      return pipeline
        ? { ...view, pipelines: { ...view.pipelines, [pipeline.ref]: pipeline } }
        : view;
    }
    case 'loom.run.snapshot': {
      const snapshot = parseLoomRunSnapshot(frame.payload);
      if (!snapshot) return view;
      const order = orderOf(snapshot.graph.entry, snapshot.graph);
      return {
        ...view,
        runs: {
          ...view.runs,
          [snapshot.run.runId]: { summary: snapshot.run, view: loomRunViewOf(snapshot), order },
        },
      };
    }
    case 'loom.run.event': {
      const event = parseLoomRunEvent(frame.payload);
      const run =
        event && Object.hasOwn(view.runs, event.runId) ? view.runs[event.runId] : undefined;
      if (!event || !run) return view;
      return {
        ...view,
        runs: {
          ...view.runs,
          [event.runId]: { ...run, view: applyLoomEvent(run.view, event.event) },
        },
      };
    }
    case 'loom.run.action':
      return { ...view, lastAction: parseLoomRunAction(frame.payload) };
    case 'loom.error': {
      const payload = (frame.payload ?? {}) as Record<string, unknown>;
      return {
        ...view,
        error: typeof payload.message === 'string' ? payload.message : 'Loom refused the request.',
      };
    }
    default:
      return view;
  }
}

/** Nodes in the order a run meets them: breadth-first from the entry, the rest after. */
function orderOf(
  entry: string,
  graph: { nodes: { id: string }[]; edges: { from: string; to: string }[] },
) {
  const ids = graph.nodes.map((n) => n.id);
  const seen = new Set<string>();
  const queue = ids.includes(entry) ? [entry] : ids.slice(0, 1);
  while (queue.length) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const edge of graph.edges) {
      if (edge.from === id && ids.includes(edge.to) && !seen.has(edge.to)) queue.push(edge.to);
    }
  }
  return [...seen, ...ids.filter((id) => !seen.has(id))];
}

/** The text a form field starts with: the input's default, as typed text. */
export function initialInputText(input: LoomInputView): string {
  if (input.default === undefined || input.default === null) return '';
  return typeof input.default === 'string' ? input.default : JSON.stringify(input.default);
}

/**
 * The value sent for one input, or undefined to leave it to the pipeline's
 * default. Numbers and booleans are parsed; arrays and objects are JSON.
 * Throws a message a person can act on when the text does not fit the type.
 */
export function inputValue(input: LoomInputView, raw: string): unknown {
  const textValue = raw.trim();
  if (!textValue) {
    if (input.required && input.default === undefined) throw new Error(`${input.name} is required`);
    return undefined;
  }
  if (textValue === initialInputText(input).trim()) return undefined;
  switch (input.type) {
    case 'integer':
    case 'number': {
      const n = Number(textValue);
      if (!Number.isFinite(n) || (input.type === 'integer' && !Number.isInteger(n))) {
        throw new Error(
          `${input.name} must be ${input.type === 'integer' ? 'a whole number' : 'a number'}`,
        );
      }
      return n;
    }
    case 'boolean':
      if (textValue !== 'true' && textValue !== 'false')
        throw new Error(`${input.name} is true or false`);
      return textValue === 'true';
    case 'array':
    case 'object': {
      let parsed: unknown;
      try {
        parsed = JSON.parse(textValue);
      } catch {
        throw new Error(`${input.name} must be JSON`);
      }
      if (input.type === 'array' && !Array.isArray(parsed)) {
        throw new Error(`${input.name} must be a JSON array`);
      }
      if (
        input.type === 'object' &&
        (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
      ) {
        throw new Error(`${input.name} must be a JSON object`);
      }
      return parsed;
    }
    default:
      return raw;
  }
}

/** Pipelines people start by hand: building blocks (tagged) go last. */
export function startablePipelines(state: LoomState | null) {
  const pipelines = (state?.library ?? []).filter((entry) => entry.kind === 'pipeline');
  const block = (tags: string[] | undefined) => (tags ?? []).includes('building-block');
  return [...pipelines.filter((p) => !block(p.tags)), ...pipelines.filter((p) => block(p.tags))];
}

export function isActive(status: string) {
  return status === 'running' || status === 'waiting';
}
