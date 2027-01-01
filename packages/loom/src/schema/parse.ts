import { parse as parseYaml } from 'yaml';
import { errorMessage, LoomError } from '../errors.js';
import {
  type EdgeDef,
  type InputDef,
  type LoopDef,
  NODE_TYPES,
  type NodeDef,
  type NodeType,
  type PipelineDef,
  type ProfileDef,
  type TriggerDef,
  type ValidationIssue,
} from '../types.js';

export const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const NODE_ID_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
/** Scope roots a node id may not shadow. */
export const RESERVED_NODE_IDS = new Set([
  'inputs',
  'vars',
  'queue',
  'run',
  'env',
  'secrets',
  'with',
  'end',
  'true',
  'false',
  'null',
  'else',
]);
const TRIGGER_KINDS = new Set(['manual', 'kanban', 'cron', 'webhook', 'watch', 'pipeline']);
const INPUT_TYPES = new Set([
  'string',
  'integer',
  'number',
  'boolean',
  'object',
  'array',
  'profile',
]);

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

class Collector {
  readonly issues: ValidationIssue[] = [];
  error(path: string, message: string): void {
    this.issues.push({ severity: 'error', path, message });
  }
}

export function parseDocument(text: string, label: string): unknown {
  try {
    const trimmed = text.trimStart();
    return trimmed.startsWith('{') ? JSON.parse(text) : parseYaml(text, { maxAliasCount: 50 });
  } catch (err) {
    throw new LoomError('parse', `${label}: ${errorMessage(err)}`);
  }
}

function parseEdgeString(text: string, path: string, c: Collector): EdgeDef[] {
  const parts = text.split('->').map((part) => part.trim());
  if (parts.length < 2 || parts.some((part) => part.length === 0)) {
    c.error(path, `Edge shorthand must look like "a -> b": ${JSON.stringify(text)}`);
    return [];
  }
  const out: EdgeDef[] = [];
  for (let i = 0; i < parts.length - 1; i += 1) {
    out.push({ from: parts[i] as string, to: parts[i + 1] as string });
  }
  return out;
}

function parseLoop(raw: unknown, path: string, c: Collector): LoopDef | undefined {
  if (!isObj(raw)) {
    c.error(path, 'loop must be an object with a max');
    return undefined;
  }
  const max = raw['max'];
  if (typeof max !== 'number' && typeof max !== 'string') {
    c.error(`${path}.max`, 'loop.max is required (a number or a {{ }} template)');
    return undefined;
  }
  if (typeof max === 'number' && (!Number.isInteger(max) || max < 0)) {
    c.error(`${path}.max`, 'loop.max must be a non-negative integer');
  }
  const loop: LoopDef = { max };
  for (const key of ['onExhausted', 'onStall'] as const) {
    const target = raw[key];
    if (target === undefined) continue;
    if (typeof target !== 'string') c.error(`${path}.${key}`, `${key} must be a node id`);
    else loop[key] = target;
  }
  return loop;
}

function parseEdges(raw: unknown, c: Collector): EdgeDef[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    c.error('edges', 'edges must be a list');
    return [];
  }
  const out: EdgeDef[] = [];
  raw.forEach((item, i) => {
    const path = `edges[${i}]`;
    if (typeof item === 'string') {
      out.push(...parseEdgeString(item, path, c));
      return;
    }
    if (!isObj(item) || typeof item['from'] !== 'string' || typeof item['to'] !== 'string') {
      c.error(path, 'An edge needs string `from` and `to`');
      return;
    }
    const edge: EdgeDef = { from: item['from'].trim(), to: item['to'].trim() };
    if (item['when'] !== undefined) {
      if (typeof item['when'] !== 'string' || !item['when'].trim())
        c.error(`${path}.when`, 'when must be a non-empty expression');
      else edge.when = item['when'].trim();
    }
    if (item['loop'] !== undefined) {
      const loop = parseLoop(item['loop'], `${path}.loop`, c);
      if (loop) edge.loop = loop;
    }
    out.push(edge);
  });
  return out;
}

function parseTriggers(raw: unknown, c: Collector): TriggerDef[] {
  if (raw === undefined) return [{ kind: 'manual', config: {} }];
  if (!Array.isArray(raw)) {
    c.error('triggers', 'triggers must be a list');
    return [];
  }
  const out: TriggerDef[] = [];
  raw.forEach((item, i) => {
    const path = `triggers[${i}]`;
    if (typeof item === 'string' && TRIGGER_KINDS.has(item)) {
      out.push({ kind: item as TriggerDef['kind'], config: {} });
      return;
    }
    const keys = isObj(item) ? Object.keys(item) : [];
    const kind = keys[0];
    if (!isObj(item) || keys.length !== 1 || kind === undefined || !TRIGGER_KINDS.has(kind)) {
      c.error(
        path,
        `A trigger is one of ${[...TRIGGER_KINDS].join(', ')}, written as \`- kind: { ... }\``,
      );
      return;
    }
    const config = item[kind];
    out.push({ kind: kind as TriggerDef['kind'], config: isObj(config) ? config : {} });
  });
  return out;
}

function parseInputs(raw: unknown, c: Collector): Record<string, InputDef> {
  if (raw === undefined) return {};
  if (!isObj(raw)) {
    c.error('inputs', 'inputs must be a map');
    return {};
  }
  const out: Record<string, InputDef> = {};
  for (const [name, def] of Object.entries(raw)) {
    const path = `inputs.${name}`;
    if (!NODE_ID_PATTERN.test(name)) c.error(path, 'Input names are letters, digits, _ and -');
    if (!isObj(def) || typeof def['type'] !== 'string' || !INPUT_TYPES.has(def['type'])) {
      c.error(path, `An input needs a type: ${[...INPUT_TYPES].join(', ')}`);
      continue;
    }
    out[name] = {
      type: def['type'] as InputDef['type'],
      ...(def['required'] === true ? { required: true } : {}),
      ...('default' in def ? { default: def['default'] } : {}),
      ...(typeof def['description'] === 'string' ? { description: def['description'] } : {}),
    };
  }
  return out;
}

function parseNodes(raw: unknown, c: Collector): Record<string, NodeDef> {
  if (!isObj(raw) || Object.keys(raw).length === 0) {
    c.error('nodes', 'A pipeline needs at least one node');
    return {};
  }
  const out: Record<string, NodeDef> = {};
  for (const [id, def] of Object.entries(raw)) {
    const path = `nodes.${id}`;
    if (!NODE_ID_PATTERN.test(id))
      c.error(path, 'Node ids start with a letter or _, then letters, digits, _ or -');
    if (RESERVED_NODE_IDS.has(id)) c.error(path, `'${id}' is reserved`);
    if (!isObj(def)) {
      c.error(path, 'A node must be a map');
      continue;
    }
    const type = def['type'];
    if (typeof type !== 'string' || !(NODE_TYPES as readonly string[]).includes(type)) {
      c.error(
        `${path}.type`,
        `Unknown node type ${JSON.stringify(type)}; one of ${NODE_TYPES.join(', ')}`,
      );
      continue;
    }
    if (
      def['onError'] !== undefined &&
      def['onError'] !== 'fail' &&
      def['onError'] !== 'continue'
    ) {
      c.error(`${path}.onError`, "onError is 'fail' or 'continue'");
    }
    out[id] = { ...def, type: type as NodeType } as NodeDef;
  }
  return out;
}

/** Shape-level parse of a pipeline document. Semantic checks live in validate.ts. */
export function normalizePipeline(raw: unknown): {
  pipeline: PipelineDef | null;
  issues: ValidationIssue[];
} {
  const c = new Collector();
  if (!isObj(raw)) {
    c.error('$', 'A pipeline document must be a map');
    return { pipeline: null, issues: c.issues };
  }
  if (raw['loom'] !== 1) c.error('loom', 'Set `loom: 1` (the pipeline format version)');
  const id = raw['id'];
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    c.error('id', 'id is lowercase letters, digits, ., _ and - (max 64)');
  }
  const nodes = parseNodes(raw['nodes'], c);
  const tags = Array.isArray(raw['tags'])
    ? raw['tags'].filter((t): t is string => typeof t === 'string')
    : [];
  const vars = isObj(raw['vars']) ? raw['vars'] : {};
  if (raw['vars'] !== undefined && !isObj(raw['vars'])) c.error('vars', 'vars must be a map');
  let budget: PipelineDef['budget'];
  if (raw['budget'] !== undefined) {
    if (!isObj(raw['budget'])) c.error('budget', 'budget must be a map');
    else {
      budget = {};
      for (const key of ['maxCostUsd', 'maxWallMs'] as const) {
        const v = raw['budget'][key];
        if (v === undefined) continue;
        if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0)
          c.error(`budget.${key}`, `${key} must be a positive number`);
        else budget[key] = v;
      }
    }
  }
  const entry = typeof raw['entry'] === 'string' ? raw['entry'] : (Object.keys(nodes)[0] ?? '');
  const resumeRaw = isObj(raw['resume']) ? raw['resume'] : {};
  const orphan = resumeRaw['orphan'] === 'kill' ? 'kill' : 'wait';
  const pipeline: PipelineDef = {
    loom: 1,
    id: typeof id === 'string' ? id : '',
    ...(typeof raw['title'] === 'string' ? { title: raw['title'] } : {}),
    ...(typeof raw['description'] === 'string' ? { description: raw['description'] } : {}),
    tags,
    inputs: parseInputs(raw['inputs'], c),
    vars,
    ...(budget ? { budget } : {}),
    triggers: parseTriggers(raw['triggers'], c),
    entry,
    nodes,
    edges: parseEdges(raw['edges'], c),
    resume: { orphan },
    ...(isObj(raw['output']) ? { output: raw['output'] } : {}),
  };
  if (raw['output'] !== undefined && !isObj(raw['output']))
    c.error('output', 'output must be a map of name: template');
  return { pipeline, issues: c.issues };
}

const STRING_LIST_FIELDS = ['tools', 'skills'] as const;

export function normalizeProfile(
  raw: unknown,
  fallbackId: string,
): { profile: ProfileDef | null; issues: ValidationIssue[] } {
  const c = new Collector();
  if (!isObj(raw)) {
    c.error('$', 'A profile document must be a map');
    return { profile: null, issues: c.issues };
  }
  const id = typeof raw['id'] === 'string' ? raw['id'] : fallbackId;
  if (!ID_PATTERN.test(id)) c.error('id', 'id is lowercase letters, digits, ., _ and -');
  const profile: ProfileDef = { id };
  for (const key of ['title', 'tier', 'provider', 'model', 'system'] as const) {
    const v = raw[key];
    if (v === undefined) continue;
    if (typeof v !== 'string') c.error(key, `${key} must be a string`);
    else profile[key] = v;
  }
  for (const key of STRING_LIST_FIELDS) {
    const v = raw[key];
    if (v === undefined) continue;
    if (!Array.isArray(v) || v.some((item) => typeof item !== 'string' || !item.trim())) {
      c.error(key, `${key} must be a list of names`);
    } else profile[key] = v.map((item: string) => item.trim());
  }
  if (raw['allowSubagents'] !== undefined) profile.allowSubagents = raw['allowSubagents'] === true;
  if (raw['budget'] !== undefined) {
    if (!isObj(raw['budget'])) c.error('budget', 'budget must be a map');
    else {
      const budget: NonNullable<ProfileDef['budget']> = {};
      for (const key of ['maxCostUsd', 'maxIterations', 'timeoutMs'] as const) {
        const v = raw['budget'][key];
        if (v === undefined) continue;
        if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0)
          c.error(`budget.${key}`, `${key} must be a positive number`);
        else budget[key] = v;
      }
      profile.budget = budget;
    }
  }
  return { profile, issues: c.issues };
}
