import type {
  AnyHookOutcome,
  HookEntry,
  HookEvent,
  HookInput,
  HookInvocationContext,
  ObservationalHookEvent,
} from '@wrongstack/contracts/types/hooks';
import type { Logger } from '@wrongstack/contracts/types/logger';
import { toErrorMessage } from '../utils/error.js';
import { runHttpHookDetailed } from './http-executor.js';
import { type HookRegistry, hookMatcherMatches } from './registry.js';
import {
  type HookExecutionFailure,
  type HookExecutionResult,
  runShellHookDetailed,
} from './shell-executor.js';

const DEFAULT_TIMEOUT_MS = 5_000;
/**
 * Background hooks are fire-and-forget: nothing waits on them, so the 5s
 * foreground budget buys no responsiveness — it only kills the scan. The
 * work they do is exactly the expensive kind (whole-repo duplicate/dead-code
 * fingerprinting), so they get a wider default. An explicit `timeoutMs` on
 * the entry still wins.
 */
const DEFAULT_BACKGROUND_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 10 * 60_000;

/**
 * Bounds on buffered background output.
 *
 * A background hook's result cannot join the turn that scheduled it, so it is
 * held until the next boundary. Two things must stay bounded: how much one
 * session can accumulate if nobody comes back for it, and how many sessions
 * are tracked at once. The per-session key matters for correctness, not just
 * memory — this runner is shared across WebUI sessions, and one session's
 * advisory scan must never surface inside another's turn.
 */
const MAX_BACKGROUND_PARTS_PER_SESSION = 16;
const MAX_BACKGROUND_SESSIONS = 32;

/** Effective timeout for one hook entry, before clamping. */
function hookTimeoutMs(entry: HookEntry): number {
  return entry.timeoutMs ?? (entry.background ? DEFAULT_BACKGROUND_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
}

/** Minimal run-state the runner reads. `Context` structurally satisfies it. */
export interface HookRunEnv {
  cwd: string;
  /** Where tools resolve relative paths (`set_working_dir`); defaults to `cwd`. */
  workingDir?: string | undefined;
  signal?: AbortSignal | undefined;
  /** Active conversation. Shared WebUI executors pass a different one per tab. */
  session?: { id: string } | undefined;
}

export interface HookRunnerOptions {
  registry: HookRegistry;
  logger?: Logger | undefined;
  /**
   * When false, ordinary hooks are skipped across every transport;
   * `policy: true` enforcement hooks still run.
   */
  allowNonPolicy?: boolean | undefined;
  /** Resolves the active session id for the `HookInput` payload. */
  sessionId?: (() => string) | undefined;
}

export interface PreToolUseResult {
  block?: boolean | undefined;
  reason?: string | undefined;
  /** Present only when a hook replaced the tool input. */
  input?: Record<string, unknown>;
  additionalContext?: string | undefined;
  contextAs?: 'inline' | 'separate' | undefined;
}

type PreToolContext = Pick<PreToolUseResult, 'additionalContext' | 'contextAs'>;
type NormalizedPreToolOutcome = PreToolContext &
  (
    | { action: 'allow' }
    | { action: 'deny'; reason: string }
    | { action: 'mutate'; input: Record<string, unknown>; reason?: string | undefined }
  );

function contextFromOutcome(outcome: AnyHookOutcome): PreToolContext {
  return {
    ...(outcome.additionalContext ? { additionalContext: outcome.additionalContext } : {}),
    ...(outcome.contextAs ? { contextAs: outcome.contextAs } : {}),
  };
}

function normalizePreToolOutcome(outcome: AnyHookOutcome): NormalizedPreToolOutcome {
  const context = contextFromOutcome(outcome);
  if ('action' in outcome) return { ...outcome, ...context };
  if (outcome.decision === 'block') {
    return {
      action: 'deny',
      reason: outcome.reason?.trim() || 'blocked by PreToolUse hook',
      ...context,
    };
  }
  if (outcome.modifiedInput && typeof outcome.modifiedInput === 'object') {
    return {
      action: 'mutate',
      input: outcome.modifiedInput,
      ...(outcome.reason ? { reason: outcome.reason } : {}),
      ...context,
    };
  }
  return { action: 'allow', ...context };
}

function malformedOutcome(outcome: AnyHookOutcome): string | undefined {
  if (!('action' in outcome)) return undefined;
  if (outcome.action === 'allow') return undefined;
  if (outcome.action === 'deny') {
    return typeof outcome.reason === 'string' && outcome.reason.trim()
      ? undefined
      : 'deny outcome requires a non-empty reason';
  }
  if (outcome.action === 'mutate') {
    return outcome.input && typeof outcome.input === 'object' && !Array.isArray(outcome.input)
      ? undefined
      : 'mutate outcome requires an object input';
  }
  return `unknown hook action: ${String((outcome as { action?: unknown }).action)}`;
}

/** The event-specific part of an observational hook's payload. */
export type ObservationalHookFields = Pick<HookInput, 'compaction' | 'subagent' | 'notification'>;

export interface PromptResult {
  block?: boolean | undefined;
  reason?: string | undefined;
  additionalContext?: string | undefined;
}

/**
 * Drives the registered hooks at each lifecycle phase. Pure orchestration —
 * the executor / pipeline / agent extension call the matching method and act on
 * the returned decision. Fail-open hooks are skipped on failure; fail-closed
 * policy hooks turn failures into explicit denials without prompting the user.
 */
export class HookRunner {
  private readonly registry: HookRegistry;
  /**
   * Background hooks are advisory and must never form an unbounded work queue.
   * Keep at most one invocation running plus the latest pending payload for
   * each registered hook per session.
   */
  private readonly backgroundRuns = new Map<
    HookEntry,
    Map<string, { pending: { payload: HookInput; env: HookRunEnv; sessionKey: string } | null }>
  >();

  /**
   * `additionalContext` produced by background hooks that finished after the
   * turn that scheduled them, keyed by session and drained at the next
   * boundary (`postToolUse` / `userPromptSubmit`).
   */
  private readonly pendingBackground = new Map<string, string[]>();

  constructor(private readonly opts: HookRunnerOptions) {
    this.registry = opts.registry;
  }

  private backgroundKey(env: HookRunEnv): string {
    return env.session?.id ?? this.opts.sessionId?.() ?? '__default__';
  }

  private bufferBackgroundContextForKey(key: string, text: string): void {
    const parts = this.pendingBackground.get(key) ?? [];
    parts.push(text);
    // Keep the newest: a stale scan is worth less than the one that just ran.
    while (parts.length > MAX_BACKGROUND_PARTS_PER_SESSION) parts.shift();
    this.pendingBackground.set(key, parts);
    if (this.pendingBackground.size > MAX_BACKGROUND_SESSIONS) {
      const oldest = this.pendingBackground.keys().next().value;
      if (oldest !== undefined && oldest !== key) this.pendingBackground.delete(oldest);
    }
  }

  /** Take (and clear) whatever this session's background hooks have produced. */
  private drainBackgroundContext(env: HookRunEnv): string[] {
    const key = this.backgroundKey(env);
    const parts = this.pendingBackground.get(key);
    if (!parts || parts.length === 0) return [];
    this.pendingBackground.delete(key);
    return parts;
  }

  /** Cheap guard so callers can skip building payloads when nothing listens. */
  has(event: HookEvent): boolean {
    return this.registry.has(event);
  }

  async preToolUse(
    toolName: string,
    toolInput: Record<string, unknown>,
    env: HookRunEnv,
    /**
     * What the tool declares about itself. Optional so existing callers (and
     * tests) keep working, but the executor always passes it — a policy hook
     * that keys on capability instead of tool name needs it to be there.
     */
    toolMeta?: { capabilities?: readonly string[] | undefined; mutating?: boolean | undefined },
  ): Promise<PreToolUseResult> {
    const entries = this.matching('PreToolUse', toolName);
    if (entries.length === 0) return {};
    const declared: Pick<HookInput, 'toolCapabilities' | 'toolMutating'> = {
      ...(toolMeta?.capabilities ? { toolCapabilities: toolMeta.capabilities } : {}),
      ...(toolMeta?.mutating === undefined ? {} : { toolMutating: toolMeta.mutating }),
    };
    let current = toolInput;
    let mutated = false;
    const contexts: string[] = [];
    let contextAs: 'inline' | 'separate' | undefined;
    const collectContext = (outcome: NormalizedPreToolOutcome): void => {
      if (outcome.additionalContext) contexts.push(outcome.additionalContext);
      if (outcome.contextAs === 'separate') contextAs = 'separate';
      else if (outcome.contextAs === 'inline' && contextAs === undefined) contextAs = 'inline';
    };
    const resultContext = (): PreToolContext => ({
      ...(contexts.length > 0 ? { additionalContext: contexts.join('\n') } : {}),
      ...(contextAs ? { contextAs } : {}),
    });
    const mutators = entries.filter((entry) => entry.stage === 'mutate');
    const validators = entries.filter((entry) => entry.stage === 'validate');

    // Mutators compose in registration order. A mutator may still deny when it
    // cannot produce a safe replacement (for example secret redaction).
    for (const entry of mutators) {
      const payload: HookInput = {
        event: 'PreToolUse',
        toolName,
        toolInput: current,
        ...declared,
        ...this.base(env),
      };
      const outcome = await this.invoke(entry, payload, env);
      if (!outcome) continue;
      const normalized = normalizePreToolOutcome(outcome);
      collectContext(normalized);
      if (normalized.action === 'deny') {
        return { block: true, reason: normalized.reason, ...resultContext() };
      }
      if (normalized.action === 'mutate') {
        current = normalized.input;
        mutated = true;
      }
    }

    // Validators all inspect the final mutated input. Rewriting from this phase
    // is rejected so no later hook can invalidate an earlier security verdict.
    for (const entry of validators) {
      const payload: HookInput = {
        event: 'PreToolUse',
        toolName,
        toolInput: current,
        ...declared,
        ...this.base(env),
      };
      const outcome = await this.invoke(entry, payload, env);
      if (!outcome) continue;
      const normalized = normalizePreToolOutcome(outcome);
      collectContext(normalized);
      if (normalized.action === 'deny') {
        return { block: true, reason: normalized.reason, ...resultContext() };
      }
      if (normalized.action === 'mutate') {
        const reason = `PreToolUse validator "${entry.name}" attempted to mutate tool arguments`;
        this.opts.logger?.warn?.(reason);
        if (entry.failurePolicy === 'closed') {
          return { block: true, reason, ...resultContext() };
        }
      }
    }
    return { ...(mutated ? { input: current } : {}), ...resultContext() };
  }

  async postToolUse(
    toolName: string,
    toolInput: unknown,
    result: NonNullable<HookInput['toolResult']>,
    env: HookRunEnv,
  ): Promise<{ additionalContext?: string | undefined; contextAs?: 'inline' | 'separate' }> {
    const payload: HookInput = {
      event: 'PostToolUse',
      toolName,
      toolInput,
      toolResult: result,
      ...this.base(env),
    };
    const entries = this.matching('PostToolUse', toolName);

    // Background hooks run fire-and-forget: nothing waits on them, so their
    // output cannot join THIS turn. It is no longer dropped, though — it is
    // buffered and delivered at the next boundary (here, or userPromptSubmit).
    // Dropping it meant an advisory plugin paid for its scan on every write
    // and the model never saw a line of the result: type-gate ran tsc,
    // dead-code-detector walked the repo, and both reported into a void.
    const foreground: HookEntry[] = [];
    for (const entry of entries) {
      if (entry.background) {
        this.scheduleBackground(entry, payload, env);
      } else {
        foreground.push(entry);
      }
    }

    const parts: string[] = [];
    let separate = false;
    if (foreground.length > 0) {
      const results = await Promise.allSettled(
        foreground.map((entry) => this.invoke(entry, payload, env)),
      );
      for (const result of results) {
        if (result.status !== 'fulfilled' || !result.value?.additionalContext) continue;
        parts.push(result.value.additionalContext);
        if (result.value.contextAs === 'separate') separate = true;
      }
    }
    // Late arrivals from earlier turns ride along with this result.
    parts.push(...this.drainBackgroundContext(env));
    return parts.length
      ? { additionalContext: parts.join('\n'), contextAs: separate ? 'separate' : 'inline' }
      : {};
  }

  /**
   * PreToolUse allowed `toolName`, but the tool never ran (denied, rejected,
   * aborted, threw). Only PostToolUse hooks registered with
   * `runWhenToolSkipped` run — hooks that must undo what their PreToolUse half
   * claimed. Output is ignored and failures are swallowed: the call already
   * has its result, and cleanup must never replace it.
   */
  async toolSkipped(
    toolName: string,
    toolInput: unknown,
    reason: string,
    env: HookRunEnv,
  ): Promise<void> {
    const entries = this.matching('PostToolUse', toolName).filter((e) => e.runWhenToolSkipped);
    if (entries.length === 0) return;
    const payload: HookInput = {
      event: 'PostToolUse',
      toolName,
      toolInput,
      toolResult: { content: reason, isError: true },
      ...this.base(env),
    };
    await Promise.allSettled(entries.map((entry) => this.invoke(entry, payload, env)));
  }

  async userPromptSubmit(prompt: string, env: HookRunEnv): Promise<PromptResult> {
    const entries = this.matching('UserPromptSubmit', undefined);
    if (entries.length === 0) {
      // A turn that ran no tools still collects whatever a background hook
      // finished since the last boundary.
      const parts = this.drainBackgroundContext(env);
      return parts.length ? { additionalContext: parts.join('\n') } : {};
    }
    const payload: HookInput = { event: 'UserPromptSubmit', prompt, ...this.base(env) };
    const hookParts: string[] = [];
    for (const entry of entries) {
      const outcome = await this.invoke(entry, payload, env);
      if (!outcome) continue;
      const denied = 'action' in outcome ? outcome.action === 'deny' : outcome.decision === 'block';
      if (denied) {
        const reason = 'reason' in outcome ? outcome.reason : undefined;
        return { block: true, reason: reason ?? 'Blocked by UserPromptSubmit hook' };
      }
      if (outcome.additionalContext) hookParts.push(outcome.additionalContext);
    }
    const parts: string[] = [...this.drainBackgroundContext(env), ...hookParts];
    return parts.length ? { additionalContext: parts.join('\n') } : {};
  }

  async sessionStart(env: HookRunEnv): Promise<{ additionalContext?: string | undefined }> {
    const payload: HookInput = { event: 'SessionStart', ...this.base(env) };
    return {
      additionalContext: await this.collectContext('SessionStart', undefined, payload, env),
    };
  }

  async stop(env: HookRunEnv): Promise<void> {
    const payload: HookInput = { event: 'Stop', ...this.base(env) };
    // An interrupted turn has ended too, but its signal is already aborted and
    // would skip every hook. Their own time limits still bound them.
    const live = env.signal?.aborted
      ? { cwd: env.cwd, workingDir: env.workingDir, session: env.session }
      : env;
    await this.collectContext('Stop', undefined, payload, live);
  }

  /**
   * Fire an observational lifecycle event (PreCompact, SubagentStop,
   * Notification, …). Matching hooks run in parallel and are awaited, but
   * their outcomes are ignored: these events cannot block or add context, and
   * a failing hook is logged and skipped whatever its failure policy.
   *
   * `matchKey` is what the registration's matcher is compared against — the
   * subagent target, the notification kind, the compaction trigger.
   */
  async observe(
    event: ObservationalHookEvent,
    fields: ObservationalHookFields,
    env: HookRunEnv,
    matchKey?: string | undefined,
  ): Promise<void> {
    const entries = this.matching(event, matchKey);
    if (entries.length === 0) return;
    const payload: HookInput = { event, ...fields, ...this.base(env) };
    await Promise.allSettled(entries.map((entry) => this.invoke(entry, payload, env)));
  }

  // ── internals ──────────────────────────────────────────────────────

  private base(env: HookRunEnv): Pick<HookInput, 'cwd' | 'workingDir' | 'sessionId'> {
    // The executor may be shared by multiple WebUI agents. Its construction-
    // time fallback identifies only the boot conversation; the call's live
    // Context is authoritative for every cloned tab/session.
    const sessionId = env.session?.id ?? this.opts.sessionId?.();
    const out: Pick<HookInput, 'cwd' | 'workingDir' | 'sessionId'> = { cwd: env.cwd };
    // Only when it differs, so payloads (and hook stdin) stay as they were
    // for the common case.
    if (env.workingDir && env.workingDir !== env.cwd) out.workingDir = env.workingDir;
    if (sessionId) out.sessionId = sessionId;
    return out;
  }

  private matching(event: HookEvent, toolName: string | undefined): readonly HookEntry[] {
    return this.registry.list(event).filter((e) => hookMatcherMatches(e.matcher, toolName));
  }

  private scheduleBackground(entry: HookEntry, payload: HookInput, env: HookRunEnv): void {
    const sessionKey = payload.sessionId ?? this.backgroundKey(env);
    let bySession = this.backgroundRuns.get(entry);
    if (bySession === undefined) {
      bySession = new Map();
      this.backgroundRuns.set(entry, bySession);
    }
    const running = bySession.get(sessionKey);
    if (running !== undefined) {
      // Intermediate advisory scans are obsolete once a newer write arrives.
      running.pending = { payload, env, sessionKey };
      return;
    }

    const state = {
      pending: null as { payload: HookInput; env: HookRunEnv; sessionKey: string } | null,
    };
    bySession.set(sessionKey, state);
    void (async () => {
      try {
        let next: { payload: HookInput; env: HookRunEnv; sessionKey: string } | null = {
          payload,
          env,
          sessionKey,
        };
        while (next !== null) {
          try {
            const outcome = await this.invoke(entry, next.payload, next.env);
            const text = outcome?.additionalContext;
            if (typeof text === 'string' && text.length > 0) {
              this.bufferBackgroundContextForKey(next.sessionKey, text);
            }
          } catch {
            // Background hooks are explicitly fail-open.
          }
          next = state.pending;
          state.pending = null;
        }
      } finally {
        bySession.delete(sessionKey);
        if (bySession.size === 0 && this.backgroundRuns.get(entry) === bySession) {
          this.backgroundRuns.delete(entry);
        }
      }
    })();
  }

  private async invoke(
    entry: HookEntry,
    payload: HookInput,
    env: HookRunEnv,
  ): Promise<AnyHookOutcome | null> {
    const allowNonPolicy = this.opts.allowNonPolicy ?? true;
    if (!allowNonPolicy && !entry.policy) return null;

    let result: HookExecutionResult;
    if (entry.kind === 'inprocess') {
      result = await this.invokeInProcess(entry, payload, env);
    } else {
      result =
        entry.kind === 'shell'
          ? await runShellHookDetailed(
              { command: entry.command, timeoutMs: hookTimeoutMs(entry) },
              payload,
              this.opts.logger,
              { signal: env.signal },
            )
          : await runHttpHookDetailed(
              { url: entry.url, headers: entry.headers, timeoutMs: hookTimeoutMs(entry) },
              payload,
              this.opts.logger,
              { signal: env.signal },
            );
    }

    if (!result.failure && result.outcome) {
      const malformed = malformedOutcome(result.outcome);
      if (malformed) {
        result = {
          outcome: null,
          failure: { kind: 'invalid_output', message: malformed },
        };
      }
    }
    if (!result.failure) return result.outcome;
    // Background failures are fail-open by contract (scheduleBackground swallows
    // them) — say so, otherwise the warn reads like the turn lost something.
    this.opts.logger?.warn?.(
      `${payload.event} ${entry.background ? 'background ' : ''}hook "${entry.name}" ` +
        `failed (${result.failure.kind}): ${result.failure.message}`,
    );
    return this.failureOutcome(entry, payload, result.failure);
  }

  private async invokeInProcess(
    entry: Extract<HookEntry, { kind: 'inprocess' }>,
    payload: HookInput,
    env: HookRunEnv,
  ): Promise<HookExecutionResult> {
    const rawTimeout = hookTimeoutMs(entry);
    const timeoutMs = Number.isFinite(rawTimeout)
      ? Math.max(1, Math.min(rawTimeout, MAX_TIMEOUT_MS))
      : DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    let timedOut = false;
    if (env.signal?.aborted) {
      return { outcome: null, failure: { kind: 'aborted', message: 'hook invocation aborted' } };
    }
    let rejectAbort: ((err: Error) => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      rejectAbort = reject;
    });
    // Prevent unhandled rejection when abort fires after race already settled.
    aborted.catch(() => undefined);
    const onParentAbort = () => {
      controller.abort(env.signal?.reason);
      rejectAbort?.(new Error('hook invocation aborted'));
    };
    env.signal?.addEventListener('abort', onParentAbort, { once: true });

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort(new Error('hook timeout'));
        reject(new Error(`timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      timer.unref?.();
    });
    const runtime: HookInvocationContext = {
      signal: controller.signal,
      deadlineAt: Date.now() + timeoutMs,
    };

    try {
      const invocation = Promise.resolve().then(() => entry.hook(payload, runtime));
      invocation.catch(() => undefined);
      const outcome = await Promise.race([invocation, timeout, aborted]);
      if (outcome === undefined) return { outcome: null };
      if (!outcome || typeof outcome !== 'object' || Array.isArray(outcome)) {
        return {
          outcome: null,
          failure: {
            kind: 'invalid_output',
            message: 'in-process hook returned a non-object outcome',
          },
        };
      }
      return { outcome };
    } catch (err) {
      const aborted = env.signal?.aborted === true;
      return {
        outcome: null,
        failure: {
          kind: timedOut ? 'timeout' : aborted ? 'aborted' : 'error',
          message: toErrorMessage(err),
        },
      };
    } finally {
      if (timer) clearTimeout(timer);
      env.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  private failureOutcome(
    entry: HookEntry,
    payload: HookInput,
    failure: HookExecutionFailure,
  ): AnyHookOutcome | null {
    if (entry.failurePolicy !== 'closed') return null;
    const reason =
      `${payload.event} policy hook "${entry.name}" failed (${failure.kind}); ` +
      'the action was denied by fail-closed policy. This is not an approval request.';
    if (payload.event === 'PreToolUse') return { action: 'deny', reason };
    if (payload.event === 'UserPromptSubmit') return { decision: 'block', reason };
    return null;
  }

  private async collectContext(
    event: HookEvent,
    toolName: string | undefined,
    payload: HookInput,
    env: HookRunEnv,
  ): Promise<string | undefined> {
    const entries = this.matching(event, toolName);
    if (entries.length === 0) return undefined;
    // Run all matching hooks in parallel — none mutate state or block;
    // each only returns additionalContext which is independently useful.
    const results = await Promise.allSettled(
      entries.map((entry) => this.invoke(entry, payload, env)),
    );
    const parts: string[] = [];
    for (const result of results) {
      if (result.status === 'fulfilled' && result.value?.additionalContext) {
        parts.push(result.value.additionalContext);
      }
    }
    return parts.length ? parts.join('\n') : undefined;
  }
}
