import { spawn as nodeSpawn } from 'node:child_process';
import { closeSync, existsSync, promises as fsp, mkdirSync, openSync } from 'node:fs';
import * as path from 'node:path';
import {
  chatScope,
  inChatScope,
  pendingChatApproval,
  type RunMeta,
  type RunStore,
} from '@wrongstack/loom';
import type { SlashCommandContext } from './command-context.js';

/**
 * Conversation-scoped Loom support for the chat surfaces: the `/loom chat`
 * verb and the chat-launched `/loom run`.
 *
 * A chat run is named up front (`RunStore.newRunId()`); the child
 * `wstack loom run` receives `--run-id <id>` and `--trigger-detail
 * chat:<session-id>` — the same preallocated-id flow the WebUI Loom view
 * uses, so no backend change is needed to attribute a run to the
 * conversation that started it.
 *
 * Fail closed: without a real session identity from the slash execution
 * (`sessionRef.current.id`) there is no chat scope — `/loom chat` refuses,
 * and `/loom run` keeps the legacy non-chat launch (no run id, no stamp).
 *
 * Approvals are fenced with the engine's `--approval-seq`: the journal seq
 * shown to the person (or their explicit override) rides the child argv,
 * and the backend re-checks it under the run's lease — an answer written
 * for an older request is refused instead of deciding whatever waits now.
 */

type LoomModule = typeof import('@wrongstack/loom');

const RUN_ID_PATTERN = /^lr_[0-9]{14}_[0-9a-f]{6}$/;
const CHAT_LIST_LIMIT = 20;
const VERIFY_STEP_MS = 200;
const VERIFY_BUDGET_MS = 1600;
const OUTPUT_LINES_LIMIT = 6;

/** Narrow context slice the chat helpers need. */
export type LoomChatContext = Pick<SlashCommandContext, 'paths' | 'projectRoot' | 'sessionRef'>;

export interface LoomSpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdio: ['ignore', number, number];
  windowsHide: boolean;
}

export type LoomSpawnFn = (
  command: string,
  args: readonly string[],
  options: LoomSpawnOptions,
) => unknown;

/** Spawn/verification seams tests inject; production uses real child_process and fs. */
export interface LoomChatDeps {
  /** Start the background `wstack loom` child. Defaults to node:child_process.spawn. */
  spawn?: LoomSpawnFn | undefined;
  /** Whether a run registered under the project state. Defaults to an fs check. */
  runDirExists?: ((runId: string) => boolean) | undefined;
  /** Pause between verification checks. Defaults to setTimeout. */
  delay?: ((ms: number) => Promise<void>) | undefined;
  /** Total budget for the registration check, in ms. */
  verifyMs?: number | undefined;
}

const defaultSpawn: LoomSpawnFn = (command, args, options) => nodeSpawn(command, args, options);

/**
 * The `chat:<session-id>` trigger detail runs of this conversation carry, or
 * undefined when the host gave no session identity: chat scoping fails
 * closed instead of falling back to a shared pseudo-scope.
 */
export function chatSessionScope(opts: LoomChatContext): string | undefined {
  const sessionId = opts.sessionRef?.current?.id;
  return sessionId ? chatScope(sessionId) : undefined;
}

/** `--name value` / `--flag` expansion, the way this command passes flags to the child. */
export function flagArgs(flags: Record<string, string | boolean>): string[] {
  return Object.entries(flags).flatMap(([name, value]) =>
    value === true ? [`--${name}`] : [`--${name}`, String(value)],
  );
}

function stateDir(opts: LoomChatContext): string {
  const dir = opts.paths?.projectDir;
  if (!dir) throw new Error('Loom chat needs the project paths');
  return dir;
}

function runsRoot(opts: LoomChatContext): string {
  return path.join(stateDir(opts), 'loom', 'runs');
}

async function openRunStore(opts: LoomChatContext): Promise<RunStore> {
  const L: LoomModule = await import('@wrongstack/loom');
  return new L.RunStore(runsRoot(opts));
}

const inScope = inChatScope;

/** The approval a run is parked on, plus the journal seq the fence checks. */
type PendingApproval = NonNullable<Awaited<ReturnType<typeof pendingChatApproval>>>;

const currentPendingRequest = pendingChatApproval;

export const CHAT_HELP = [
  'Usage: /loom chat [list]',
  '       /loom chat status <run-id>',
  '       /loom chat approve [<run-id>] <choice> [--approval-seq <seq>]',
  '',
  'Runs started from this conversation by /loom run. `list` shows them,',
  '`status` one of them, `approve` decides the approval one is waiting on —',
  'name the run id when several wait, and the approval seq to answer exactly',
  'that request. Project-wide verbs stay on /loom itself.',
].join('\n');

/** `/loom chat [list|status|approve]` — the conversation-scoped verbs. */
export async function chatCommand(
  opts: LoomChatContext,
  args: readonly string[],
  flags: Record<string, string | boolean>,
  deps: LoomChatDeps = {},
): Promise<string> {
  const scope = chatSessionScope(opts);
  if (!scope) {
    return "/loom chat needs this conversation's session identity, which this host did not provide. Project-wide verbs still work: /loom runs, /loom pending, /loom logs <run-id>.";
  }
  const action = args[0] ?? 'list';
  if (action !== 'list' && action !== 'status' && action !== 'approve') return CHAT_HELP;
  const store = await openRunStore(opts);
  if (action === 'list') return chatList(store, scope);
  if (action === 'status') return chatStatus(store, scope, args[1]);
  return chatApprove(opts, store, scope, args.slice(1), flags, deps);
}

async function chatList(store: RunStore, scope: string): Promise<string> {
  const runs = (await store.list()).filter((meta) => inScope(meta, scope));
  if (!runs.length) {
    return 'No runs started from this conversation yet. Start one with /loom run <ref>.';
  }
  const lines = runs
    .slice(0, CHAT_LIST_LIMIT)
    .map(
      (meta) => `${meta.runId}  ${meta.status.padEnd(11)} ${meta.pipelineId}  ${meta.createdAt}`,
    );
  const waiting = runs.filter((meta) => meta.status === 'waiting').length;
  if (waiting > 0) {
    lines.push(
      '',
      waiting === 1
        ? 'Waiting: /loom chat approve <choice>'
        : 'Waiting: /loom chat approve <run-id> <choice>',
    );
  }
  return lines.join('\n');
}

async function chatStatus(
  store: RunStore,
  scope: string,
  runId: string | undefined,
): Promise<string> {
  if (!runId) return 'Usage: /loom chat status <run-id>';
  let meta: RunMeta;
  try {
    meta = await store.readMeta(runId);
  } catch (err) {
    return `loom: ${(err as Error).message}`;
  }
  if (!inScope(meta, scope)) {
    return `${runId} was not started from this conversation. Project-wide view: /loom logs ${runId}`;
  }
  const lines = [
    `${meta.runId}  ${meta.status}  ${meta.pipelineId}`,
    `started ${meta.createdAt} · updated ${meta.updatedAt}`,
  ];
  if (meta.error) lines.push(`error: ${meta.error.kind} ${meta.error.message}`);
  for (const [key, value] of Object.entries(meta.output ?? {}).slice(0, OUTPUT_LINES_LIMIT)) {
    lines.push(`output ${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
  }
  const pending = await currentPendingRequest(store, meta);
  if (pending) {
    lines.push(
      `waiting at ${pending.request.node} (seq ${pending.seq}): ${pending.request.message}`,
      `/loom chat approve <${pending.request.options.join('|')}>${
        pending.request.expiresAt ? `  (decides itself at ${pending.request.expiresAt})` : ''
      }`,
    );
  }
  lines.push(`Detail: /loom logs ${meta.runId}`);
  return lines.join('\n');
}

type SeqFlag = { ok: true; seq: number | undefined } | { ok: false };

/** `--approval-seq <seq>`: answer only the approval carrying this journal seq. */
function parseApprovalSeq(value: string | boolean | undefined): SeqFlag {
  if (value === undefined || value === false) return { ok: true, seq: undefined };
  const seq = typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(seq) && seq > 0 ? { ok: true, seq } : { ok: false };
}

/** Launch the fenced approval: the child re-checks the seq under the run's lease. */
function approveBackground(
  opts: LoomChatContext,
  runId: string,
  choice: string,
  seq: number,
  deps: LoomChatDeps,
): Promise<string> {
  return launchLoomBackground(
    opts,
    {
      verb: 'approve',
      argv: ['approve', runId, choice, '--approval-seq', String(seq)],
      label: `approve ${runId} ${choice}`,
    },
    deps,
  );
}

async function chatApprove(
  opts: LoomChatContext,
  store: RunStore,
  scope: string,
  rest: readonly string[],
  flags: Record<string, string | boolean>,
  deps: LoomChatDeps,
): Promise<string> {
  const seqFlag = parseApprovalSeq(flags['approval-seq']);
  if (!seqFlag.ok) {
    return '--approval-seq must be the journal seq of the approval, e.g. --approval-seq 9.';
  }
  const seqOverride = seqFlag.seq;
  const runs = (await store.list()).filter((meta) => inScope(meta, scope));
  const waiting: { meta: RunMeta; pending: PendingApproval }[] = [];
  for (const meta of runs) {
    const pending = await currentPendingRequest(store, meta);
    if (pending) waiting.push({ meta, pending });
  }
  const [first, second] = rest;
  if (first !== undefined && RUN_ID_PATTERN.test(first)) {
    const meta = runs.find((candidate) => candidate.runId === first);
    if (!meta) {
      return `${first} was not started from this conversation. Project-wide approval: /loom approve ${first} <choice>`;
    }
    if (second === undefined) return 'Usage: /loom chat approve <run-id> <choice>';
    const pending = await currentPendingRequest(store, meta);
    const seq = seqOverride ?? pending?.seq;
    if (seq === undefined) return `Run ${first} is not waiting for an approval.`;
    if (pending && !pending.request.options.includes(second)) {
      return `'${second}' is not one of ${pending.request.options.join(', ')}.`;
    }
    return approveBackground(opts, first, second, seq, deps);
  }
  if (!waiting.length) {
    return runs.length
      ? 'Nothing in this conversation is waiting for an approval.'
      : 'No runs started from this conversation yet. Start one with /loom run <ref>.';
  }
  if (waiting.length > 1) {
    return [
      'Several runs are waiting; name the run id:',
      ...waiting.map(
        (w) =>
          `/loom chat approve ${w.meta.runId} <${w.pending.request.options.join('|')}>  (seq ${w.pending.seq})`,
      ),
    ].join('\n');
  }
  const pendingOne = waiting[0];
  if (!pendingOne) return 'Nothing in this conversation is waiting for an approval.';
  if (first === undefined) {
    return [
      `${pendingOne.meta.runId} is waiting at ${pendingOne.pending.request.node} (seq ${pendingOne.pending.seq}): ${pendingOne.pending.request.message}`,
      `Approve: /loom chat approve <${pendingOne.pending.request.options.join('|')}>`,
    ].join('\n');
  }
  if (!pendingOne.pending.request.options.includes(first)) {
    return `'${first}' is not one of ${pendingOne.pending.request.options.join(', ')}.`;
  }
  return approveBackground(
    opts,
    pendingOne.meta.runId,
    first,
    seqOverride ?? pendingOne.pending.seq,
    deps,
  );
}

export interface ChatRunRequest {
  /** The pipeline ref or file argument (`/loom run <ref>`). */
  ref: string | undefined;
  /** `name=value` positional pairs after the ref — the original syntax. */
  pairs: readonly string[];
  flags: Record<string, string | boolean>;
}

/**
 * `/loom run`: with a session identity the run is named up front, stamped
 * with the conversation (`--trigger-detail chat:<session-id>`), takes typed
 * inputs via `--inputs-json` (materialized for the child's `--inputs-file`)
 * or a pass-through `--inputs-file`, and the reply reports whether the run
 * registered. Without a session identity the legacy launch is kept verbatim:
 * no run id, no stamp, no typed JSON form.
 */
export async function startRun(
  opts: LoomChatContext,
  req: ChatRunRequest,
  deps: LoomChatDeps = {},
): Promise<string> {
  if (!req.ref) return 'Usage: /loom run <ref|file> [name=value ...]';
  const scope = chatSessionScope(opts);
  if (!scope) {
    if (req.flags['inputs-json'] !== undefined) {
      return "--inputs-json needs a chat launch, which needs this conversation's session identity; use --inputs-file or `wstack loom run` here.";
    }
    const head = ['run', req.ref, ...req.pairs];
    return launchLoomBackground(
      opts,
      { verb: 'run', argv: [...head, ...flagArgs(req.flags)], label: head.join(' ') },
      deps,
    );
  }
  if ('run-id' in req.flags) {
    return '`--run-id` is allocated by /loom; drop it and use the run id this command returns (manual naming stays on `wstack loom run --run-id`).';
  }
  if ('trigger-detail' in req.flags) {
    return '`--trigger-detail` is stamped from this conversation by /loom; drop it.';
  }
  const rawJson = req.flags['inputs-json'];
  if (rawJson !== undefined && typeof req.flags['inputs-file'] === 'string') {
    return 'Use either --inputs-file or --inputs-json, not both.';
  }
  const L: LoomModule = await import('@wrongstack/loom');
  const runId = L.RunStore.newRunId();
  let inputsFile: string | undefined;
  if (rawJson !== undefined) {
    const inputs = typeof rawJson === 'string' ? parseJsonObject(rawJson) : undefined;
    if (!inputs) {
      return '--inputs-json must be a JSON object, e.g. --inputs-json \'{"topic":"x"}\'.';
    }
    inputsFile = await writeInputsFile(opts, runId, inputs);
  }
  const extra = Object.entries(req.flags).flatMap(([name, value]) =>
    name === 'inputs-json' ? [] : value === true ? [`--${name}`] : [`--${name}`, String(value)],
  );
  const argv = [
    'run',
    req.ref,
    ...req.pairs,
    '--run-id',
    runId,
    '--trigger-detail',
    scope,
    ...extra,
  ];
  if (inputsFile) argv.push('--inputs-file', inputsFile);
  return launchLoomBackground(opts, { verb: 'run', argv, label: req.ref, runId }, deps);
}

function parseJsonObject(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Invalid JSON and non-object JSON share one clear error below.
  }
  return undefined;
}

/** Where the WebUI Loom view puts launch inputs: `<drivers>/inputs/<run-id>.json`. */
async function writeInputsFile(
  opts: LoomChatContext,
  runId: string,
  inputs: Record<string, unknown>,
): Promise<string> {
  const dir = path.join(stateDir(opts), 'loom', 'drivers', 'inputs');
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${runId}.json`);
  await fsp.writeFile(file, JSON.stringify(inputs), 'utf8');
  return file;
}

interface BackgroundLaunch {
  /** Subcommand argv after `loom`, including the verb. */
  argv: readonly string[];
  /** Verb only — names the log file and error messages. */
  verb: string;
  /** Text in the standard "Started …" message and the run's pipeline line. */
  label: string;
  /** Preallocated run id — triggers the registration check when present. */
  runId?: string | undefined;
}

/**
 * Start `wstack loom <argv>` the way this command always has: detached, stdio
 * into a log file under `<projectDir>/loom/drivers`. With a preallocated run
 * id the reply also reports whether the run registered inside a short
 * bounded window, separating "launched" from "verified" without polling the
 * child's exit.
 */
export async function launchLoomBackground(
  opts: LoomChatContext,
  launch: BackgroundLaunch,
  deps: LoomChatDeps = {},
): Promise<string> {
  const { resolveWstackCommand } = await import('@wrongstack/loom');
  const wstack = resolveWstackCommand();
  const drivers = path.join(stateDir(opts), 'loom', 'drivers');
  mkdirSync(drivers, { recursive: true });
  const logFile = path.join(drivers, `slash-${Date.now()}-${launch.verb}.log`);
  const spawn = deps.spawn ?? defaultSpawn;
  const fd = openSync(logFile, 'w');
  try {
    const child = spawn(wstack.command, [...wstack.prefix, 'loom', ...launch.argv], {
      cwd: opts.projectRoot,
      env: process.env,
      stdio: ['ignore', fd, fd],
      windowsHide: true,
    });
    (child as { unref(): void }).unref();
  } catch (err) {
    return `Could not start wstack loom ${launch.verb}: ${(err as Error).message}`;
  } finally {
    closeSync(fd);
  }
  if (!launch.runId) {
    return [
      `Started \`wstack loom ${launch.label}\` in the background.`,
      'Follow it with /loom runs and /loom logs <run-id>.',
      `Its output: ${logFile}`,
    ].join('\n');
  }
  const runId = launch.runId;
  if (await registeredSoon(opts, runId, deps)) {
    return [
      `Loom run ${runId} launched from this conversation and registered.`,
      `Pipeline: ${launch.label}`,
      `Follow: /loom chat · /loom logs ${runId}`,
      `Output: ${logFile}`,
    ].join('\n');
  }
  return [
    `Loom run ${runId} launched from this conversation; it has not registered yet.`,
    `Verify: /loom chat status ${runId} (a bad pipeline ref never registers).`,
    `Output: ${logFile}`,
  ].join('\n');
}

async function registeredSoon(
  opts: LoomChatContext,
  runId: string,
  deps: LoomChatDeps,
): Promise<boolean> {
  const exists =
    deps.runDirExists ?? ((id: string) => existsSync(path.join(runsRoot(opts), id, 'run.json')));
  const delay =
    deps.delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const budget = deps.verifyMs ?? VERIFY_BUDGET_MS;
  for (let waited = 0; ; waited += VERIFY_STEP_MS) {
    if (exists(runId)) return true;
    if (waited >= budget) return false;
    await delay(VERIFY_STEP_MS);
  }
}
