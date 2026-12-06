/**
 * Loom pipeline model. A pipeline is a directed graph of nodes; edges carry
 * optional guard expressions and loop bounds. See docs/designs/loom-design.md.
 */

/** JSON Schema subset understood by `validateJsonSchema` (schema/json-schema.ts). */
export type JsonSchema = Record<string, unknown>;

export type LibraryTier = 'bundled' | 'user' | 'project';

export const TERMINAL_SUCCESS = 'end.success';
export const TERMINAL_FAILURE = 'end.failure';
export type Terminal = typeof TERMINAL_SUCCESS | typeof TERMINAL_FAILURE;

export function isTerminal(id: string): id is Terminal {
  return id === TERMINAL_SUCCESS || id === TERMINAL_FAILURE;
}

export type InputType =
  | 'string'
  | 'integer'
  | 'number'
  | 'boolean'
  | 'object'
  | 'array'
  | 'profile';

export interface InputDef {
  type: InputType;
  required?: boolean | undefined;
  default?: unknown;
  description?: string | undefined;
}

export interface Budget {
  maxCostUsd?: number | undefined;
  maxWallMs?: number | undefined;
}

/** Every node type the schema knows. Some arrive in later delivery stages. */
export const NODE_TYPES = [
  'agent',
  'llm',
  'check',
  'set',
  'switch',
  'approval',
  'map',
  'pipeline',
  'kanban',
  'http',
  'notify',
  'wait',
  'script',
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

/** Node types this build can execute. The rest validate as "not available yet". */
export const EXECUTABLE_NODE_TYPES: ReadonlySet<NodeType> = new Set([
  'agent',
  'llm',
  'check',
  'set',
  'switch',
  'approval',
  'pipeline',
  'map',
  'wait',
  'notify',
  'http',
  'kanban',
  'script',
]);

export type OnError = 'fail' | 'continue';

interface NodeBase {
  type: NodeType;
  title?: string | undefined;
  /** Explicit write flag; otherwise derived (§7.3). */
  writes?: boolean | undefined;
  /** What a node error does: fail the run (agent/llm default) or continue routing (check default). */
  onError?: OnError | undefined;
}

export interface AgentNodeDef extends NodeBase {
  type: 'agent';
  /** Profile reference (`tier:id`, or a template resolving to one). */
  profile: string;
  /** Prompt body: a `prompts/<id>.md` reference or inline text with `{{ }}` templates. */
  prompt: string;
  /** Extra template values exposed to the prompt as `with.<key>`. */
  with?: Record<string, unknown> | undefined;
  output?: JsonSchema | undefined;
  budget?: { maxCostUsd?: number | undefined; maxIterations?: number | undefined } | undefined;
  timeoutMs?: number | undefined;
}

export interface LlmNodeDef extends NodeBase {
  type: 'llm';
  profile?: string | undefined;
  provider?: string | undefined;
  model?: string | undefined;
  system?: string | undefined;
  prompt: string;
  with?: Record<string, unknown> | undefined;
  output?: JsonSchema | undefined;
  timeoutMs?: number | undefined;
}

export interface CheckNodeDef extends NodeBase {
  type: 'check';
  run: string;
  cwd?: string | undefined;
  timeoutMs?: number | undefined;
  /** Environment variable NAMES passed through from the host env. */
  env?: string[] | undefined;
}

export interface SetNodeDef extends NodeBase {
  type: 'set';
  vars?: Record<string, unknown> | undefined;
}

export interface SwitchNodeDef extends NodeBase {
  type: 'switch';
}

export interface ApprovalNodeDef extends NodeBase {
  type: 'approval';
  /** Shown to the person deciding; `{{ }}` templates allowed. */
  message: string;
  /** Choices offered; the chosen one is `<id>.output.choice`. Default: approve, reject. */
  options?: string[] | undefined;
  /** Decide automatically after this long. */
  timeoutMs?: number | undefined;
  /** The choice taken on timeout; without it a timed-out approval fails the node. */
  onTimeout?: string | undefined;
}

export interface PipelineNodeDef extends NodeBase {
  type: 'pipeline';
  /** Library ref of the pipeline to run as a child (template allowed). */
  ref: string;
  /** The child's inputs. */
  with?: Record<string, unknown> | undefined;
}

export interface MapNodeDef extends NodeBase {
  type: 'map';
  /** Expression template yielding the list to map over. */
  items: string;
  /** Child pipeline run once per item. */
  pipeline: string;
  /** The child's inputs; `item` and `index` are in scope. */
  with?: Record<string, unknown> | undefined;
  /** Children run at once. Default 1. */
  concurrency?: number | undefined;
}

export interface WaitNodeDef extends NodeBase {
  type: 'wait';
  /** Delay in milliseconds (template allowed). */
  ms?: number | string | undefined;
  /** Wait until this project-relative path exists. */
  untilFile?: string | undefined;
  timeoutMs?: number | undefined;
}

export interface NotifyNodeDef extends NodeBase {
  type: 'notify';
  text: string;
  /** Where to deliver; the host decides which channels exist. Default `run`. */
  channel?: string | undefined;
}

export interface HttpNodeDef extends NodeBase {
  type: 'http';
  url: string;
  method?: string | undefined;
  headers?: Record<string, string> | undefined;
  body?: unknown;
  /** Hostnames this node may reach. Required. */
  allowHosts: string[];
  /** Allow loopback and private addresses (off by default). */
  allowPrivate?: boolean | undefined;
  timeoutMs?: number | undefined;
}

export interface KanbanNodeDef extends NodeBase {
  type: 'kanban';
  op: 'note' | 'link' | 'create' | 'move';
  [key: string]: unknown;
}

export interface ScriptNodeDef extends NodeBase {
  type: 'script';
  /** Body of an async JavaScript function; `input` and `tools` are in scope. Never a template. */
  code: string;
  /** Rendered, then handed to the program as the JSON value `input`. */
  with?: Record<string, unknown> | undefined;
  /** Narrows the tools the program may call; what the host allows is the ceiling. */
  tools?: string[] | undefined;
  timeoutMs?: number | undefined;
  maxCalls?: number | undefined;
  cwd?: string | undefined;
}

export type NodeDef =
  | AgentNodeDef
  | LlmNodeDef
  | CheckNodeDef
  | SetNodeDef
  | SwitchNodeDef
  | ApprovalNodeDef
  | PipelineNodeDef
  | MapNodeDef
  | WaitNodeDef
  | NotifyNodeDef
  | HttpNodeDef
  | KanbanNodeDef
  | ScriptNodeDef;

export interface LoopDef {
  /** Maximum traversals of this edge in one run. Number or `{{ }}` template. */
  max: number | string;
  /** Where to go when `max` is exceeded. Default: end.failure. */
  onExhausted?: string | undefined;
  /** Where to go when two consecutive iterations look identical. Default: end.failure. */
  onStall?: string | undefined;
}

export interface EdgeDef {
  from: string;
  to: string;
  /** Guard expression; `else` matches when no earlier edge did. Absent = always. */
  when?: string | undefined;
  loop?: LoopDef | undefined;
}

export interface TriggerDef {
  kind: 'manual' | 'kanban' | 'cron' | 'webhook' | 'watch' | 'pipeline';
  config: Record<string, unknown>;
}

export interface PipelineDef {
  loom: 1;
  id: string;
  title?: string | undefined;
  description?: string | undefined;
  tags: string[];
  inputs: Record<string, InputDef>;
  vars: Record<string, unknown>;
  budget?: Budget | undefined;
  triggers: TriggerDef[];
  entry: string;
  nodes: Record<string, NodeDef>;
  edges: EdgeDef[];
  resume: { orphan: 'wait' | 'kill' };
  /** Rendered when the run succeeds; a parent `pipeline`/`map` node reads it as `output.output`. */
  output?: Record<string, unknown> | undefined;
}

export interface ProfileDef {
  id: string;
  title?: string | undefined;
  /** Model tier hint when no explicit model is pinned. */
  tier?: string | undefined;
  provider?: string | undefined;
  model?: string | undefined;
  /** System prompt addition: `prompts/<id>.md` reference or inline text. Appended, never replacing. */
  system?: string | undefined;
  tools?: string[] | undefined;
  skills?: string[] | undefined;
  /** Allow this profile's agents to spawn subagents (default false → --max-spawns 0). */
  allowSubagents?: boolean | undefined;
  budget?:
    | {
        maxCostUsd?: number | undefined;
        maxIterations?: number | undefined;
        timeoutMs?: number | undefined;
      }
    | undefined;
}

/** A library item reference resolved to its tier and file. */
export interface LibraryRef {
  tier: LibraryTier;
  id: string;
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  /** Dotted location, e.g. `nodes.review.output` or `edges[3].when`. */
  path: string;
  message: string;
}
