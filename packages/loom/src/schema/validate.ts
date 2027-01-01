import { errorMessage } from '../errors.js';
import { isKnownFunction } from '../expr/functions.js';
import { parseExpression, referencedFunctions, referencedRoots } from '../expr/parser.js';
import { templateExpressions } from '../expr/template.js';
import {
  EXECUTABLE_NODE_TYPES,
  type InputDef,
  isTerminal,
  type NodeDef,
  type PipelineDef,
  type ValidationIssue,
} from '../types.js';
import { lintJsonSchema } from './json-schema.js';

/** Scope roots every expression may read, besides node ids. */
const BASE_ROOTS = new Set(['inputs', 'vars', 'queue', 'run', 'env', 'with']);

/**
 * Names a trigger's `config.inputs` templates may read, per kind. These are
 * rendered by the scheduler (cron/watch/webhook) and the Kanban queue with
 * exactly this scope, before any run exists, so pipeline roots are not visible.
 */
const TRIGGER_INPUT_ROOTS: Readonly<Record<string, readonly string[]>> = {
  cron: ['firedAt'],
  watch: ['changedAt'],
  webhook: ['payload', 'event', 'headers', 'label'],
  kanban: ['task'],
};

export interface ValidateOptions {
  /** Tool names that exist on this host; when given, profile/agent tools are checked against it. */
  knownTools?: ReadonlySet<string> | undefined;
}

class Issues {
  readonly list: ValidationIssue[] = [];
  error(path: string, message: string): void {
    this.list.push({ severity: 'error', path, message });
  }
  warn(path: string, message: string): void {
    this.list.push({ severity: 'warning', path, message });
  }
}

function checkExpression(
  source: string,
  path: string,
  roots: ReadonlySet<string>,
  out: Issues,
): void {
  try {
    const expr = parseExpression(source);
    for (const root of referencedRoots(expr)) {
      if (!roots.has(root)) out.error(path, `Unknown name '${root}' in ${JSON.stringify(source)}`);
    }
    for (const fn of referencedFunctions(expr)) {
      if (!isKnownFunction(fn)) out.error(path, `Unknown function '${fn}()'`);
    }
  } catch (err) {
    out.error(path, errorMessage(err));
  }
}

function checkTemplates(
  value: unknown,
  path: string,
  roots: ReadonlySet<string>,
  out: Issues,
): void {
  if (typeof value === 'string') {
    if (!value.includes('{{')) return;
    const open = (value.match(/\{\{/g) ?? []).length;
    const close = (value.match(/\}\}/g) ?? []).length;
    if (open !== close) {
      out.error(path, 'Unbalanced {{ }}');
      return;
    }
    for (const expr of templateExpressions(value)) checkExpression(expr, path, roots, out);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      checkTemplates(item, `${path}[${i}]`, roots, out);
    });
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      // An output schema is data, not a template.
      if (key === 'output' && path.split('.').length === 2) continue;
      // A script's code is program text, checked by checkS2Node, never rendered.
      if (key === 'code' && path.split('.').length === 2) continue;
      checkTemplates(item, `${path}.${key}`, roots, out);
    }
  }
}

function inputDefaultMatches(def: InputDef): boolean {
  const v = def.default;
  switch (def.type) {
    case 'string':
    case 'profile':
      return typeof v === 'string';
    case 'integer':
      return Number.isInteger(v);
    case 'number':
      return typeof v === 'number';
    case 'boolean':
      return typeof v === 'boolean';
    case 'array':
      return Array.isArray(v);
    default:
      return v !== null && typeof v === 'object' && !Array.isArray(v);
  }
}

function checkNode(
  id: string,
  node: NodeDef,
  roots: ReadonlySet<string>,
  out: Issues,
  opts: ValidateOptions,
): void {
  const path = `nodes.${id}`;
  if (!EXECUTABLE_NODE_TYPES.has(node.type)) {
    out.error(`${path}.type`, `Node type '${node.type}' is not available in this build yet`);
  }
  const requireString = (key: string): void => {
    const v = (node as unknown as Record<string, unknown>)[key];
    if (typeof v !== 'string' || !v.trim())
      out.error(`${path}.${key}`, `${node.type} nodes need a ${key}`);
  };
  if (node.type === 'agent') {
    requireString('profile');
    requireString('prompt');
  }
  if (node.type === 'llm') {
    requireString('prompt');
    if (node.profile === undefined && node.model === undefined && node.provider === undefined) {
      // Fine: the user's default provider/model is used.
    }
  }
  if (node.type === 'check') requireString('run');
  if (node.type === 'set' && (node.vars === undefined || typeof node.vars !== 'object')) {
    out.error(`${path}.vars`, 'set nodes need a vars map');
  }
  if ((node.type === 'agent' || node.type === 'llm') && node.output !== undefined) {
    for (const problem of lintJsonSchema(node.output, `${path}.output`))
      out.error(`${path}.output`, problem);
  }
  if ((node.type === 'agent' || node.type === 'llm') && node.with !== undefined) {
    if (typeof node.with !== 'object' || Array.isArray(node.with))
      out.error(`${path}.with`, 'with must be a map');
  }
  if (node.type === 'check' && node.env !== undefined) {
    if (
      !Array.isArray(node.env) ||
      node.env.some((name) => typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    ) {
      out.error(`${path}.env`, 'env is a list of environment variable NAMES');
    }
  }
  checkS2Node(node, path, requireString, out);
  if (opts.knownTools && Array.isArray((node as unknown as Record<string, unknown>)['tools'])) {
    for (const tool of (node as unknown as Record<string, unknown>)['tools'] as unknown[]) {
      if (typeof tool === 'string' && !opts.knownTools.has(tool))
        out.error(`${path}.tools`, `Unknown tool '${tool}'`);
    }
  }
  // A map node's child inputs also see the current `item` and its `index`.
  checkTemplates(
    node,
    path,
    node.type === 'map' ? new Set([...roots, 'item', 'index']) : roots,
    out,
  );
}

const KANBAN_OPS: Record<string, string[]> = {
  note: ['text'],
  link: ['url'],
  create: ['title'],
  move: ['column'],
};

function isPositiveInt(value: unknown, max: number): boolean {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;
}

/** Rules for the node types added in delivery stage 2. */
function checkS2Node(
  node: NodeDef,
  path: string,
  requireString: (key: string) => void,
  out: Issues,
): void {
  switch (node.type) {
    case 'approval': {
      requireString('message');
      const options = node.options ?? ['approve', 'reject'];
      if (
        !Array.isArray(options) ||
        options.length === 0 ||
        options.some((o) => typeof o !== 'string' || !o.trim()) ||
        new Set(options).size !== options.length
      ) {
        out.error(`${path}.options`, 'options is a non-empty list of distinct choices');
      } else if (node.onTimeout !== undefined && !options.includes(node.onTimeout)) {
        out.error(`${path}.onTimeout`, `onTimeout must be one of ${options.join(', ')}`);
      }
      if (node.onTimeout !== undefined && node.timeoutMs === undefined) {
        out.warn(`${path}.onTimeout`, 'onTimeout has no effect without timeoutMs');
      }
      break;
    }
    case 'pipeline':
      requireString('ref');
      break;
    case 'map':
      requireString('items');
      requireString('pipeline');
      if (node.concurrency !== undefined && !isPositiveInt(node.concurrency, 16)) {
        out.error(`${path}.concurrency`, 'concurrency is an integer from 1 to 16');
      }
      break;
    case 'wait':
      if (node.ms === undefined && node.untilFile === undefined) {
        out.error(path, 'wait nodes need ms or untilFile');
      }
      break;
    case 'notify':
      requireString('text');
      break;
    case 'http':
      requireString('url');
      if (
        !Array.isArray(node.allowHosts) ||
        node.allowHosts.length === 0 ||
        node.allowHosts.some((h) => typeof h !== 'string' || !h.trim())
      ) {
        out.error(`${path}.allowHosts`, 'http nodes need allowHosts: the hostnames they may reach');
      }
      break;
    case 'kanban': {
      const required = KANBAN_OPS[node.op];
      if (!required) {
        out.error(`${path}.op`, `op is one of ${Object.keys(KANBAN_OPS).join(', ')}`);
        break;
      }
      for (const key of required) requireString(key);
      break;
    }
    case 'script': {
      requireString('code');
      if (typeof node.code === 'string' && node.code.includes('{{')) {
        out.error(
          `${path}.code`,
          'Script code is never a template: pass values through with: and read them from input',
        );
      }
      for (const key of ['allow', 'capabilities', 'yolo', 'grants', 'permissions']) {
        if (key in node) {
          out.error(
            `${path}.${key}`,
            'A pipeline cannot grant tool capabilities; the user passes --allow when running it',
          );
        }
      }
      if (
        node.tools !== undefined &&
        (!Array.isArray(node.tools) || node.tools.some((t) => typeof t !== 'string' || !t))
      ) {
        out.error(`${path}.tools`, 'tools is a list of tool names');
      }
      break;
    }
    default:
      break;
  }
}

/** Cycles that contain no `loop:` edge. Each is reported once by its node path. */
function unboundedCycles(pipeline: PipelineDef): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const edge of pipeline.edges) {
    if (edge.loop) {
      for (const fallbackTarget of [edge.loop.onExhausted, edge.loop.onStall]) {
        if (fallbackTarget && !isTerminal(fallbackTarget)) {
          const list = adjacency.get(edge.from) ?? [];
          list.push(fallbackTarget);
          adjacency.set(edge.from, list);
        }
      }
      continue;
    }
    if (isTerminal(edge.to)) continue;
    const list = adjacency.get(edge.from) ?? [];
    list.push(edge.to);
    adjacency.set(edge.from, list);
  }
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const visit = (node: string): void => {
    state.set(node, 'visiting');
    stack.push(node);
    for (const next of adjacency.get(node) ?? []) {
      const s = state.get(next);
      if (s === 'visiting') cycles.push([...stack.slice(stack.indexOf(next)), next]);
      else if (s === undefined) visit(next);
    }
    stack.pop();
    state.set(node, 'done');
  };
  for (const node of Object.keys(pipeline.nodes)) if (!state.has(node)) visit(node);
  return cycles;
}

export function validatePipeline(
  pipeline: PipelineDef,
  opts: ValidateOptions = {},
): ValidationIssue[] {
  const out = new Issues();
  const nodeIds = new Set(Object.keys(pipeline.nodes));
  const roots = new Set([...BASE_ROOTS, ...nodeIds]);
  const targetExists = (id: string): boolean => nodeIds.has(id) || isTerminal(id);

  if (!nodeIds.has(pipeline.entry))
    out.error('entry', `Entry node '${pipeline.entry}' does not exist`);

  for (const [name, def] of Object.entries(pipeline.inputs)) {
    if ('default' in def && def.default !== undefined && !inputDefaultMatches(def)) {
      out.error(`inputs.${name}.default`, `Default does not match type ${def.type}`);
    }
    if (def.required && 'default' in def)
      out.warn(`inputs.${name}`, 'A required input with a default is never missing');
  }
  checkTemplates(pipeline.vars, 'vars', roots, out);
  if (pipeline.output) checkTemplates(pipeline.output, 'output', roots, out);

  pipeline.triggers.forEach((trigger, i) => {
    const inputRoots = TRIGGER_INPUT_ROOTS[trigger.kind];
    const inputs = trigger.config['inputs'];
    if (inputRoots && inputs !== undefined) {
      checkTemplates(inputs, `triggers[${i}].config.inputs`, new Set(inputRoots), out);
    }
  });

  for (const [id, node] of Object.entries(pipeline.nodes)) checkNode(id, node, roots, out, opts);

  const outgoing = new Map<string, number[]>();
  pipeline.edges.forEach((edge, i) => {
    const path = `edges[${i}]`;
    if (!nodeIds.has(edge.from)) out.error(`${path}.from`, `Unknown node '${edge.from}'`);
    if (!targetExists(edge.to)) out.error(`${path}.to`, `Unknown node '${edge.to}'`);
    if (edge.when !== undefined && edge.when !== 'else')
      checkExpression(edge.when, `${path}.when`, roots, out);
    if (edge.loop) {
      if (typeof edge.loop.max === 'string')
        checkTemplates(edge.loop.max, `${path}.loop.max`, roots, out);
      for (const key of ['onExhausted', 'onStall'] as const) {
        const target = edge.loop[key];
        if (target !== undefined && !targetExists(target))
          out.error(`${path}.loop.${key}`, `Unknown node '${target}'`);
      }
    }
    const list = outgoing.get(edge.from) ?? [];
    list.push(i);
    outgoing.set(edge.from, list);
  });

  for (const [from, indexes] of outgoing) {
    let catchAll = -1;
    indexes.forEach((edgeIndex, position) => {
      const edge = pipeline.edges[edgeIndex];
      if (!edge) return;
      if (catchAll >= 0) {
        out.warn(
          `edges[${edgeIndex}]`,
          `Never taken: an earlier edge from '${from}' always matches`,
        );
      }
      if (edge.when === undefined || edge.when === 'else') {
        if (edge.when === 'else' && position === 0)
          out.warn(`edges[${edgeIndex}].when`, "'else' on the first edge always matches");
        if (catchAll < 0) catchAll = edgeIndex;
      }
    });
  }

  // Kanban task text and webhook payloads are written by others: spliced into a
  // shell command they become code. Script nodes take data through with:.
  const external = pipeline.triggers.some((t) => t.kind === 'kanban' || t.kind === 'webhook');
  if (external) {
    for (const [id, node] of Object.entries(pipeline.nodes)) {
      if (node.type !== 'check') continue;
      for (const key of ['run', 'cwd'] as const) {
        const value = node[key];
        if (typeof value !== 'string') continue;
        if (templateExpressions(value).some((expr) => /\binputs\b/.test(expr))) {
          out.warn(
            `nodes.${id}.${key}`,
            'This pipeline takes inputs from Kanban tasks or webhooks; putting them into a shell command lets their authors run code. Pass them to an agent, or to a script node through with:',
          );
        }
      }
    }
  }

  for (const cycle of unboundedCycles(pipeline)) {
    out.error(
      'edges',
      `Cycle ${cycle.join(' -> ')} has no loop: edge with a max; mark the back edge with loop: { max: N }`,
    );
  }

  // Reachability from the entry, following every edge and loop redirect.
  const reachable = new Set<string>();
  const queue = nodeIds.has(pipeline.entry) ? [pipeline.entry] : [];
  while (queue.length) {
    const node = queue.shift() as string;
    if (reachable.has(node)) continue;
    reachable.add(node);
    for (const edge of pipeline.edges) {
      if (edge.from !== node) continue;
      for (const target of [edge.to, edge.loop?.onExhausted, edge.loop?.onStall]) {
        if (target && nodeIds.has(target) && !reachable.has(target)) queue.push(target);
      }
    }
  }
  for (const id of nodeIds) {
    if (!reachable.has(id)) out.warn(`nodes.${id}`, 'Unreachable from the entry node');
  }
  return out.list;
}

export function hasErrors(issues: readonly ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}

export function formatIssues(issues: readonly ValidationIssue[]): string {
  return issues
    .map(
      (issue) =>
        `${issue.severity === 'error' ? 'error' : 'warn '} ${issue.path}: ${issue.message}`,
    )
    .join('\n');
}
