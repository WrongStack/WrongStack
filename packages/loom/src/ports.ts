import type { NodeUsage } from './journal/events.js';
import type { JsonSchema } from './types.js';

/** One headless agent run (§4.1). */
export interface AgentRequest {
  runId: string;
  node: string;
  attempt: number;
  cwd: string;
  prompt: string;
  /** Text appended to WrongStack's system prompt (profile system + inlined skills). */
  systemAppend: string;
  provider?: string | undefined;
  model?: string | undefined;
  /** Tool allowlist; an empty list means "no tools" (an llm node). */
  tools?: string[] | undefined;
  /** Pre-approve these tools (only ever from trusted library tiers). */
  allowedTools?: string[] | undefined;
  outputSchema?: JsonSchema | undefined;
  maxCostUsd?: number | undefined;
  maxIterations?: number | undefined;
  timeoutMs?: number | undefined;
  allowSubagents: boolean;
  /** Continue an earlier session (resume after the engine died). */
  resumeSessionId?: string | undefined;
  /** Files the runner writes: child stdout (stream-json), system prompt, schema. */
  files: { output: string; system: string; schema: string };
  signal: AbortSignal;
  onSpawn?: ((pid: number) => void | Promise<void>) | undefined;
  onSession?: ((sessionId: string) => void | Promise<void>) | undefined;
  onEvent?: ((event: Record<string, unknown>) => void) | undefined;
}

export interface AgentResult {
  status: 'done' | 'error' | 'timeout' | 'cancelled';
  sessionId?: string | undefined;
  finalText: string;
  structuredOutput?: unknown;
  schemaErrors?: string[] | undefined;
  error?: string | undefined;
  usage?: NodeUsage | undefined;
}

export interface AgentRunner {
  run(request: AgentRequest): Promise<AgentResult>;
  /** Read a finished child's result from its output file (orphan recovery); null when incomplete. */
  collect(outputFile: string): Promise<AgentResult | null>;
  /** First session id announced in an output file, if any. */
  sessionIdFrom(outputFile: string): Promise<string | undefined>;
}

export interface ShellRequest {
  command: string;
  cwd: string;
  env: Record<string, string>;
  timeoutMs?: number | undefined;
  outputFile: string;
  signal: AbortSignal;
  onSpawn?: ((pid: number) => void | Promise<void>) | undefined;
}

export interface ShellResult {
  exitCode: number | null;
  timedOut: boolean;
  cancelled: boolean;
  /** Combined stdout+stderr, capped. */
  log: string;
}

export interface ShellRunner {
  run(request: ShellRequest): Promise<ShellResult>;
}

export interface ProcessControl {
  isAlive(pid: number): boolean;
  kill(pid: number): Promise<void>;
}

export interface SkillSource {
  /** Bodies of the named skills (frontmatter stripped); unknown names are reported, not thrown. */
  load(names: readonly string[]): Promise<{ name: string; body: string }[]>;
}

export interface HttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string | undefined;
  timeoutMs: number;
  allowPrivate: boolean;
  signal: AbortSignal;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
}

export interface HttpClient {
  request(request: HttpRequest): Promise<HttpResponse>;
}

/** Delivers `notify` node messages. Unknown channels throw. */
export interface Notifier {
  notify(channel: string, text: string, info: { runId: string; node: string }): Promise<void>;
}

/** The parts of a Kanban task a pipeline sees. */
export interface KanbanTaskView {
  id: string;
  boardId: string;
  title: string;
  description: string;
  columnId: string;
  labels: string[];
  successCriteria: string[];
}

/** A reserved task: the lease Loom must heartbeat and settle. */
export interface KanbanClaim {
  boardId: string;
  taskId: string;
  leaseId: string;
  leaseExpiresAt: string;
  task: KanbanTaskView;
}

/**
 * Kanban access for queue triggers and `kanban` nodes. `sessionId` attributes
 * every board event (Loom uses `loom:<runId>`, or `loom-serve:<pid>` for claims).
 */
export interface KanbanPort {
  reserve(query: {
    sessionId: string;
    boardId?: string | undefined;
    columnId?: string | undefined;
    query?: string | undefined;
    leaseTtlMs: number;
  }): Promise<KanbanClaim | null>;
  start(claim: KanbanClaim, sessionId: string, actor: string): Promise<void>;
  /** Extend the lease; false when the lease was lost (recovered by someone else). */
  heartbeat(claim: KanbanClaim, sessionId: string, leaseExpiresAt: string): Promise<boolean>;
  complete(
    claim: KanbanClaim,
    sessionId: string,
    result: { actor: string; summary: string; evidence: { url: string; title: string } },
  ): Promise<void>;
  fail(
    claim: KanbanClaim,
    sessionId: string,
    failure: { actor: string; error: string },
  ): Promise<void>;
  note(boardId: string, taskId: string, text: string, sessionId: string): Promise<void>;
  link(
    boardId: string,
    taskId: string,
    link: { url: string; title: string },
    sessionId: string,
  ): Promise<void>;
  create(
    boardId: string,
    task: { title: string; description?: string | undefined; columnId?: string | undefined },
    sessionId: string,
  ): Promise<{ taskId: string }>;
  move(boardId: string, taskId: string, columnId: string, sessionId: string): Promise<void>;
}

/** Five-field cron, the same semantics as Automation (`runtime/automation/schedule.ts`). */
export interface CronPort {
  validate(expression: string, timezone: string): void;
  next(expression: string, timezone: string, after: number): number;
}

export interface ScriptRequest {
  /** Program text exactly as the pipeline wrote it. */
  code: string;
  /** The rendered `with:` map. */
  input: unknown;
  tools?: string[] | undefined;
  timeoutMs: number;
  maxCalls?: number | undefined;
  cwd: string;
  signal: AbortSignal;
}

export interface ScriptResult {
  ok: boolean;
  /** What the program returned (JSON-safe), when it finished. */
  value?: unknown;
  /** The host's account of the run: result, tool-call summary, console output. */
  text: string;
  calls: number;
  error?: string | undefined;
}

/**
 * Runs `script` nodes. The host owns the tool policy: which tools exist and
 * which capabilities they get come from the user (`--allow`), never from the
 * pipeline file.
 */
export interface ScriptRunner {
  run(request: ScriptRequest): Promise<ScriptResult>;
}

export interface LoomPorts {
  agent: AgentRunner;
  shell: ShellRunner;
  process: ProcessControl;
  http?: HttpClient | undefined;
  notifier?: Notifier | undefined;
  kanban?: KanbanPort | undefined;
  script?: ScriptRunner | undefined;
  skills?: SkillSource | undefined;
  /**
   * The environment a `check` node without an `env:` list inherits. Hosts pass
   * a credential-filtered environment (WrongStack's `buildChildEnv`) so provider
   * keys and the vault passphrase never reach pipeline commands. Without it, a
   * check gets only the base variables shells need (PATH, HOME, TEMP, ...).
   */
  baseEnv?: (() => NodeJS.ProcessEnv) | undefined;
  /** Hash of the working-tree change, used by loop stall detection. */
  treeFingerprint?: ((cwd: string) => Promise<string>) | undefined;
  now?: (() => Date) | undefined;
}
