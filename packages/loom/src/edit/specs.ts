import type { InputType, NodeType } from '../types.js';

/**
 * What the editor's inspector shows for each node type, input and profile.
 * The schema and validator stay the authority; these only drive forms.
 */

export type FieldKind =
  /** One line of text. */
  | 'text'
  /** Several lines; `{{ }}` templates allowed. */
  | 'template'
  /** An expression without braces (edge guards, `map.items`). */
  | 'expression'
  /** Program text, never templated (script code, shell commands). */
  | 'code'
  | 'number'
  | 'boolean'
  | 'enum'
  /** A list of short strings. */
  | 'list'
  /** A map of name → template (`with:`, `vars:`, `headers:`). */
  | 'map'
  /** A JSON Schema for a node's structured output. */
  | 'schema'
  /** Any JSON value. */
  | 'json'
  /** A profile reference (`tier:id`) or a template naming one. */
  | 'profile'
  /** A prompt: a `prompts/<id>` reference or inline text. */
  | 'prompt'
  /** A pipeline reference. */
  | 'pipeline'
  /** Tool names from this host. */
  | 'tools'
  /** Skill names from this host. */
  | 'skills'
  /** A provider id from the model catalog. */
  | 'provider'
  /** A model id for the chosen provider. */
  | 'model'
  /** Another node of this pipeline (or a terminal). */
  | 'node';

export interface FieldSpec {
  /** Dotted path inside the node (`budget.maxCostUsd`). */
  key: string;
  kind: FieldKind;
  /** English label; surfaces translate `loom.field.<key>` and fall back to it. */
  label: string;
  required?: boolean | undefined;
  options?: readonly string[] | undefined;
  /** Short English hint. */
  hint?: string | undefined;
}

const COMMON: FieldSpec[] = [
  { key: 'title', kind: 'text', label: 'Title' },
  {
    key: 'onError',
    kind: 'enum',
    label: 'On error',
    options: ['fail', 'continue'],
    hint: 'fail ends the run; continue routes on with ok = false',
  },
  { key: 'writes', kind: 'boolean', label: 'Writes files', hint: 'Takes the project write lock' },
];

const TIMEOUT: FieldSpec = { key: 'timeoutMs', kind: 'number', label: 'Timeout (ms)' };
const WITH: FieldSpec = {
  key: 'with',
  kind: 'map',
  label: 'Values',
  hint: 'Available to the prompt or program as with.<name>',
};
const OUTPUT: FieldSpec = {
  key: 'output',
  kind: 'schema',
  label: 'Structured output',
  hint: 'The reply must be JSON matching this schema',
};

export const NODE_FIELDS: Readonly<Record<NodeType, readonly FieldSpec[]>> = {
  agent: [
    { key: 'profile', kind: 'profile', label: 'Profile', required: true },
    { key: 'prompt', kind: 'prompt', label: 'Prompt', required: true },
    WITH,
    OUTPUT,
    { key: 'budget.maxCostUsd', kind: 'number', label: 'Cost cap (USD)' },
    { key: 'budget.maxIterations', kind: 'number', label: 'Iteration cap' },
    TIMEOUT,
  ],
  llm: [
    { key: 'profile', kind: 'profile', label: 'Profile' },
    { key: 'provider', kind: 'provider', label: 'Provider' },
    { key: 'model', kind: 'model', label: 'Model' },
    { key: 'system', kind: 'template', label: 'System prompt' },
    { key: 'prompt', kind: 'prompt', label: 'Prompt', required: true },
    WITH,
    OUTPUT,
    TIMEOUT,
  ],
  check: [
    { key: 'run', kind: 'code', label: 'Command', required: true },
    { key: 'cwd', kind: 'text', label: 'Working directory' },
    { key: 'env', kind: 'list', label: 'Environment variables passed through' },
    TIMEOUT,
  ],
  set: [{ key: 'vars', kind: 'map', label: 'Variables', hint: 'Run variables to set' }],
  switch: [],
  approval: [
    { key: 'message', kind: 'template', label: 'Question', required: true },
    { key: 'options', kind: 'list', label: 'Choices', hint: 'Default: approve, reject' },
    TIMEOUT,
    { key: 'onTimeout', kind: 'text', label: 'Choice on timeout' },
  ],
  pipeline: [
    { key: 'ref', kind: 'pipeline', label: 'Pipeline', required: true },
    { key: 'with', kind: 'map', label: 'Inputs' },
  ],
  map: [
    { key: 'items', kind: 'template', label: 'Items', required: true },
    { key: 'pipeline', kind: 'pipeline', label: 'Pipeline per item', required: true },
    { key: 'with', kind: 'map', label: 'Inputs', hint: 'item and index are in scope' },
    { key: 'concurrency', kind: 'number', label: 'At once' },
  ],
  kanban: [
    {
      key: 'op',
      kind: 'enum',
      label: 'Operation',
      options: ['note', 'link', 'create', 'move'],
      required: true,
    },
    { key: 'board', kind: 'text', label: 'Board', hint: 'Default: the run subject board' },
    { key: 'task', kind: 'text', label: 'Task', hint: 'Default: the run subject task' },
    { key: 'text', kind: 'template', label: 'Message' },
    { key: 'url', kind: 'text', label: 'Link URL' },
    { key: 'title', kind: 'text', label: 'Title' },
    { key: 'description', kind: 'template', label: 'Description' },
    { key: 'column', kind: 'text', label: 'Column' },
  ],
  http: [
    { key: 'url', kind: 'text', label: 'URL', required: true },
    {
      key: 'method',
      kind: 'enum',
      label: 'Method',
      options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    },
    { key: 'headers', kind: 'map', label: 'Headers' },
    { key: 'body', kind: 'json', label: 'Body' },
    { key: 'allowHosts', kind: 'list', label: 'Allowed hosts', required: true },
    { key: 'allowPrivate', kind: 'boolean', label: 'Allow private addresses' },
    TIMEOUT,
  ],
  notify: [
    { key: 'text', kind: 'template', label: 'Message', required: true },
    { key: 'channel', kind: 'text', label: 'Channel' },
  ],
  wait: [
    { key: 'ms', kind: 'number', label: 'Delay (ms)' },
    { key: 'untilFile', kind: 'text', label: 'Until this file exists' },
    TIMEOUT,
  ],
  script: [
    {
      key: 'code',
      kind: 'code',
      label: 'Program',
      required: true,
      hint: 'Body of an async function; input and tools are in scope',
    },
    WITH,
    { key: 'tools', kind: 'tools', label: 'Tools it may call' },
    { key: 'maxCalls', kind: 'number', label: 'Tool call cap' },
    { key: 'cwd', kind: 'text', label: 'Working directory' },
    TIMEOUT,
  ],
};

/** Fields for a node type, the shared ones last. */
export function nodeFields(type: NodeType): readonly FieldSpec[] {
  return [...NODE_FIELDS[type], ...COMMON];
}

/** What a new node of each type starts with: valid as soon as it is placed. */
export function nodeDefaults(type: NodeType): Record<string, unknown> {
  switch (type) {
    case 'agent':
      return { type, profile: 'bundled:implementer', prompt: 'Describe the task here.' };
    case 'llm':
      return { type, prompt: 'Answer in one sentence.' };
    case 'check':
      return { type, run: 'echo ok' };
    case 'set':
      return { type, vars: {} };
    case 'approval':
      return { type, message: 'Continue?', options: ['approve', 'reject'] };
    case 'pipeline':
      return { type, ref: '' };
    case 'map':
      return { type, items: '{{ [] }}', pipeline: '' };
    case 'kanban':
      return { type, op: 'note', text: 'Loom ran.' };
    case 'http':
      return { type, url: 'https://example.com', allowHosts: ['example.com'] };
    case 'notify':
      return { type, text: 'Done.' };
    case 'wait':
      return { type, ms: 1000 };
    case 'script':
      return { type, code: 'return input;' };
    default:
      return { type };
  }
}

export const INPUT_TYPES: readonly InputType[] = [
  'string',
  'integer',
  'number',
  'boolean',
  'object',
  'array',
  'profile',
];

export const PROFILE_FIELDS: readonly FieldSpec[] = [
  { key: 'title', kind: 'text', label: 'Title' },
  { key: 'provider', kind: 'provider', label: 'Provider' },
  { key: 'model', kind: 'model', label: 'Model' },
  {
    key: 'tier',
    kind: 'text',
    label: 'Model tier',
    hint: 'A hint only; pin a provider and model to choose one',
  },
  {
    key: 'system',
    kind: 'prompt',
    label: 'System prompt addition',
    hint: 'Appended to the agent prompt, never replacing it',
  },
  { key: 'tools', kind: 'tools', label: 'Tools' },
  { key: 'skills', kind: 'skills', label: 'Skills' },
  { key: 'allowSubagents', kind: 'boolean', label: 'May start subagents' },
  { key: 'budget.maxCostUsd', kind: 'number', label: 'Cost cap (USD)' },
  { key: 'budget.maxIterations', kind: 'number', label: 'Iteration cap' },
  { key: 'budget.timeoutMs', kind: 'number', label: 'Timeout (ms)' },
];
