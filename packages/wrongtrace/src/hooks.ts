/**
 * WrongTrace guardrail hooks — shared by every host that executes tools.
 *
 * Originally lived in `@wrongstack/cli/wiring`; moved here so the CLI
 * leader, fleet subagents, the standalone WebUI server, and runtime-package
 * light subagents register the identical gate without cross-importing each
 * other. These are STRUCTURAL functions: they deliberately avoid an
 * `@wrongstack/core` dependency (the adapter package stays decoupled from
 * every runtime inside WrongStack), so hosts register them on their own
 * `HookRegistry` and the structural parameter types accept core's richer
 * `HookInput`.
 *
 * Behaviour:
 *   preToolUse:  resolve the target path from toolInput; run the
 *                WrongTrace pre-flight (health + lock state). A file
 *                locked by ANOTHER owner DENIES the call with the
 *                owner/expiry in the reason — the model sees it and can
 *                pick another file. A lock owned by THIS session is
 *                treated as available (self-owner exemption) so the
 *                acquire-in-pre/release-in-post pairing stays usable —
 *                a leaked own lock (executor denied/threw before postToolUse)
 *                never blocks the session's own retry. Healthy/fragile/
 *                offline daemons ALLOW; fragile files additionally get a
 *                one-line "prefer surgical edits" nudge via additionalContext.
 *                On allow we also ACQUIRE the daemon lock for the edit
 *                (owner = session id) so peers see the claim.
 *   postToolUse: release the lock acquired in preToolUse (path-keyed).
 *                The daemon TTL is the leak backstop if execution never
 *                completes.
 *
 * Concurrency: lock bookkeeping is scoped PER HOOK PAIR (per runner), not
 * process-global, and reference-counted. A shared module-level map would let
 * one executor's postToolUse release another executor's active lock when the
 * same path is claimed by two in-process runners. `createWrongTraceHookPair`
 * allocates its own counter map; it is also safe to share ONE pair across
 * concurrent executors (standalone WebUI parent + SDD-wizard workers, or the
 * fleet runner across subagents) — overlapping claims increment the count and
 * the daemon lock is only released when the LAST finisher's postToolUse
 * decrements it to zero.
 *
 * Failure philosophy: COORDINATION optimization, never a hard dependency.
 * Daemon offline → everything allows. Any throw inside the hooks must be
 * swallowed by the caller-side catch below so a slow daemon (timeout) can
 * never add latency surprises to the edit path.
 */

import { isAbsolute, resolve } from 'node:path';
import { getWrongTrace, preflightFileEdit } from './gate.js';

/**
 * Structural subset of the host's `HookInput` this hook actually reads.
 * Core's `HookInput` (and any host equivalent carrying `toolName` +
 * `toolInput`) is structurally assignable to this, which is what lets the
 * same factory serve every host without a framework dependency here.
 */
export interface WrongTraceHookInput {
  toolName?: string | undefined;
  toolInput?: unknown;
  /**
   * The session this call runs in (HookRunner fills it per call). Wins over the
   * pair's `sessionId()`: one pair can serve several sessions (WebUI tabs).
   */
  sessionId?: string | undefined;
}

/** Mutually-exclusive pre-flight verdict, mirroring core's contract. */
export type WrongTracePreToolUseOutcome =
  | { action: 'allow'; additionalContext?: string | undefined }
  | { action: 'deny'; reason: string };

/**
 * Typed gate-decision events emitted by the hooks when a host supplies an
 * `emit` callback. One event per decision point — denied edit, fragile
 * nudge, lock acquired / race-lost / released. Hosts map these onto their
 * EventBus (e.g. `events.emit('wrongtrace.gate.decision', e)`); the
 * adapter itself stays transport-agnostic.
 */
export type WrongTraceGateDecisionEvent =
  | { kind: 'deny'; path: string; reason: string }
  | { kind: 'allow-fragile'; path: string; reasons: readonly string[] }
  | { kind: 'lock-acquired'; path: string; owner: string }
  | { kind: 'lock-conflict-race'; path: string }
  | { kind: 'lock-released'; path: string };

/** Tools that mutate a single target file and must pass the gate. */
const EDIT_TOOLS = new Set(['edit', 'write', 'replace', 'patch', 'codebase-ast-replace']);

/**
 * Extract the target file path from a mutating tool's input, if present.
 *
 * Order matters: `file` (codebase-ast-replace) MUST come before any
 * selector-ish field — `target` is the body/full AST selector, never a
 * path, so it must not be treated as one. Multi-file inputs resolve to
 * their first concrete file; `patch` has no single derivable target (the
 * diff payload names its own files), so its optional `directory` is the
 * coarsest honest claim and a bare `patch` input (no directory) yields
 * `undefined` → gate allows without a claim.
 */
function targetPathOf(toolInput: unknown): string | undefined {
  if (!toolInput || typeof toolInput !== 'object') return undefined;
  const t = toolInput as Record<string, unknown>;
  // Single-file keys: edit/write → `path`, codebase-ast-replace → `file`.
  for (const key of ['path', 'file_path', 'file']) {
    const v = t[key];
    if (typeof v === 'string' && v.length > 0) return v;
  }
  // `replace` accepts files: string | string[]. The string form is a
  // comma-separated list (`"a.ts,b.ts"`); taken whole it named a file that
  // does not exist, so a peer's lock on `a.ts` was never seen. Split it the
  // way `replace` does — on commas outside `{…}`, so `*.{ts,md}` stays one
  // entry — and resolve the first entry, exactly like the array form.
  const files = t['files'];
  if (typeof files === 'string') {
    const first = firstFileListEntry(files);
    if (first) return first;
  }
  if (Array.isArray(files) && files.length > 0) {
    for (const entry of files) {
      if (typeof entry === 'string' && entry.trim().length > 0) return entry.trim();
    }
  }
  // `patch` accepts an optional directory.
  const dir = t['directory'];
  if (typeof dir === 'string' && dir.length > 0) return dir;
  return undefined;
}

/** First non-empty entry of a comma-separated file list, ignoring commas inside `{…}`. */
function firstFileListEntry(list: string): string | undefined {
  let depth = 0;
  let current = '';
  for (const ch of list) {
    if (ch === '{') depth++;
    else if (ch === '}' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      if (current.trim()) return current.trim();
      current = '';
      continue;
    }
    current += ch;
  }
  return current.trim() || undefined;
}

/** Emit a gate-decision event without ever letting a throw escape. */
function emitSafe(
  emit: ((event: WrongTraceGateDecisionEvent) => void) | undefined,
  event: WrongTraceGateDecisionEvent,
): void {
  try {
    emit?.(event);
  } catch {
    // Observability must never break the edit path.
  }
}

export interface WrongTraceHookPair {
  /** Pre-flight + claim. Denies when another owner holds the file. */
  preToolUse: (
    input: WrongTraceHookInput,
    runtime?: unknown,
  ) => Promise<WrongTracePreToolUseOutcome | undefined>;
  /** Release the lock claimed by `preToolUse` for the same path. */
  postToolUse: (input: WrongTraceHookInput) => Promise<void>;
}

export interface WrongTraceHookOptions {
  /** Typed gate-decision event sink (host maps it onto its EventBus). */
  emit?: (event: WrongTraceGateDecisionEvent) => void;
  /**
   * Directory a relative tool path is resolved against (the session's cwd).
   * Defaults to `process.cwd()`.
   */
  baseDir?: () => string | undefined;
}

/**
 * The lock key the daemon sees. The daemon is machine-wide, so a relative
 * path is not a file: every project's `index.html` would share one lock and
 * block each other for the TTL. Resolve it against the session's directory.
 */
function absoluteTarget(path: string, opts: WrongTraceHookOptions): string {
  return isAbsolute(path) ? resolve(path) : resolve(opts.baseDir?.() || process.cwd(), path);
}

/**
 * Per-runner lock bookkeeping. Reference-counted: when one hook pair is
 * shared across concurrent executors (standalone WebUI parent + SDD-wizard
 * workers, or the fleet runner across subagents), overlapping claims on the
 * same path increment the count and the daemon lock is only released when
 * the LAST finisher's postToolUse decrements it to zero — a sibling finishing
 * early can never unlock a path another in-flight edit still holds.
 *
 * Counts PARTICIPANTS, not just acquirers: a lock-conflict-race preToolUse
 * (claim failed but the edit proceeds) also increments, so the racer's own
 * postToolUse decrements its own entry instead of a sibling's claim. The
 * final release is owner-guarded: when a race touched the path, count-zero
 * does not prove the lock is ours, so the daemon's file-health is consulted
 * before unlocking (a peer's lock is never released).
 */
function newWrongTraceLockCounter(): Map<string, number> {
  return new Map<string, number>();
}

/**
 * Shared reference counts, one map per lock-owner identity.
 *
 * The daemon lock is keyed by path and stamped with an owner, so the unit that
 * must agree on "how many edits hold this path" is the OWNER, not the hook-pair
 * object. Production wires exactly that shape: the standalone WebUI builds one
 * pair for the leader (`standalone-hooks.ts`) and one for the workers
 * (`standalone-delegation.ts`), both stamping `wrongstack:<session.id>`.
 *
 * A fresh map per pair meant those two never saw each other's count: whichever
 * finished first reached zero, passed its own (empty) guards, and unlocked the
 * path while the sibling's edit was still in flight, the one outcome the
 * refcount exists to prevent. Keying by owner makes the count mean what the
 * contract above says it means, and it is safe because a different owner has a
 * different claim key and therefore a disjoint entry.
 *
 * Entries live for the process lifetime (like the `legacyLocks` map below).
 * They must not be evicted when they empty: a pair that already decided to
 * unlock keeps a reference to the map while it awaits the daemon, and a
 * replaced map would hide a concurrent re-claim from its epoch guard.
 */
const sharedLockCounters = new Map<string, Map<string, number>>();

function sharedLockCounterFor(owner: string): Map<string, number> {
  let counters = sharedLockCounters.get(owner);
  if (!counters) {
    counters = newWrongTraceLockCounter();
    sharedLockCounters.set(owner, counters);
  }
  return counters;
}

// Race-flag ledger keyed by the counters map identity, so pairs AND the
// legacy factories (which share the module-level `legacyLocks` map) see the
// same "did a race touch this path" state for the same map.
const racedByCounters = new WeakMap<Map<string, number>, Set<string>>();

function racedSetFor(counters: Map<string, number>): Set<string> {
  let set = racedByCounters.get(counters);
  if (!set) {
    set = new Set<string>();
    racedByCounters.set(counters, set);
  }
  return set;
}

// Acquiring identity per path, keyed by the counters map identity. The
// owner-guard at release compares the daemon's lock_owner against the owner
// the claim was ACTUALLY acquired with — not re-derived from sessionId() —
// so legacy post hooks (which are built with an empty session identity) can
// still verify and release locks their paired pre hook acquired.
const claimedOwnerByCounters = new WeakMap<Map<string, number>, Map<string, string>>();

function claimedOwnerSetFor(counters: Map<string, number>): Map<string, string> {
  let map = claimedOwnerByCounters.get(counters);
  if (!map) {
    map = new Map<string, string>();
    claimedOwnerByCounters.set(counters, map);
  }
  return map;
}

// Pre-hook claims still running, keyed like the counters. A host timeout can
// abandon a pre hook whose daemon claim then lands after the tool ran.
const pendingByCounters = new WeakMap<Map<string, number>, Map<string, Set<Promise<unknown>>>>();

function pendingFor(counters: Map<string, number>): Map<string, Set<Promise<unknown>>> {
  let map = pendingByCounters.get(counters);
  if (!map) {
    map = new Map<string, Set<Promise<unknown>>>();
    pendingByCounters.set(counters, map);
  }
  return map;
}

// Post-hook daemon unlockFile calls still in flight, keyed like the counters.
// A subsequent preToolUse on the same key must wait for an in-flight unlockFile
// to settle before acquiring the new daemon lock; otherwise the prior post hook's
// unlockFile lands after the new lockFile and releases the active lock mid-edit.
const releasingByCounters = new WeakMap<Map<string, number>, Map<string, Set<Promise<unknown>>>>();

function releasingFor(counters: Map<string, number>): Map<string, Set<Promise<unknown>>> {
  let map = releasingByCounters.get(counters);
  if (!map) {
    map = new Map<string, Set<Promise<unknown>>>();
    releasingByCounters.set(counters, map);
  }
  return map;
}

const pathEpochByCounters = new WeakMap<Map<string, number>, Map<string, number>>();

function pathEpochFor(counters: Map<string, number>): Map<string, number> {
  let map = pathEpochByCounters.get(counters);
  if (!map) {
    map = new Map<string, number>();
    pathEpochByCounters.set(counters, map);
  }
  return map;
}

function bumpPathEpoch(counters: Map<string, number>, path: string): void {
  const epochs = pathEpochFor(counters);
  epochs.set(path, (epochs.get(path) ?? 0) + 1);
}

/** How long a post hook waits for an in-flight claim before leaving it to the TTL. */
const CLAIM_SETTLE_MS = 10_000;

async function settleWithin(work: Set<Promise<unknown>>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all([...work]).catch(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
}

/**
 * A claim belongs to the session that took it: another session's skipped
 * PostToolUse on the same path must not release it.
 */
function claimKey(input: WrongTraceHookInput, path: string, fallbackSessionId: string): string {
  const sid = input.sessionId || fallbackSessionId;
  return sid ? `${sid}\0${path}` : path;
}

function acquireLock(counters: Map<string, number>, path: string): void {
  counters.set(path, (counters.get(path) ?? 0) + 1);
}

function releaseLock(counters: Map<string, number>, path: string, onZero: () => void): void {
  const next = counters.get(path)! - 1;
  if (next > 0) {
    counters.set(path, next);
    return;
  }
  counters.delete(path);
  onZero();
}

/**
 * Create a pre/post hook PAIR sharing one per-runner reference-counted lock
 * map. Every host should use this when wiring both phases: the pairing
 * guarantees `postToolUse` only releases locks this exact pair's
 * `preToolUse` claimed (see concurrency note at the top of this file), and
 * the reference count keeps the daemon lock held while any sibling executor
 * sharing the pair still has the path in flight.
 */
export function createWrongTraceHookPair(
  sessionId: () => string,
  opts: WrongTraceHookOptions = {},
  counters?: Map<string, number>,
): WrongTraceHookPair {
  const emit = opts.emit;
  // Resolve PER CALL: the claim key carries the session, and one pair can serve
  // several sessions (WebUI tabs). A pair built without an explicit map shares
  // the process-wide map of its owner, so two pairs wiring the same owner (the
  // leader and worker pairs the standalone WebUI builds) count the same path.
  // See `sharedLockCounters`.
  const countersFor = (input: WrongTraceHookInput): Map<string, number> =>
    counters ?? sharedLockCounterFor(`wrongstack:${input.sessionId || sessionId()}`);

  return {
    async preToolUse(input, _runtime) {
      if (!EDIT_TOOLS.has(input.toolName ?? '')) return undefined;
      const target = targetPathOf(input.toolInput);
      if (!target) return undefined;
      const path = absoluteTarget(target, opts);
      const sid = input.sessionId || sessionId();
      const owner = `wrongstack:${sid}`;
      // The separate legacy post hook has no session callback. If the payload
      // omits the session, both legacy phases must use the path alone. The
      // daemon owner still uses sid, and explicit session IDs stay isolated.
      const counters = countersFor(input);
      const key = claimKey(input, path, counters === legacyLocks ? '' : sid);

      // The host may stop waiting for this hook (its timeout) while the daemon
      // claim below still lands. The post hook then waits for it instead of
      // finding no claim and leaving the lock to the TTL.
      const pending = pendingFor(counters);
      let inFlightSet = pending.get(key);
      if (!inFlightSet) {
        inFlightSet = new Set<Promise<unknown>>();
        pending.set(key, inFlightSet);
      }
      const work = claim();
      inFlightSet.add(work);
      try {
        return await work;
      } finally {
        inFlightSet.delete(work);
        if (inFlightSet.size === 0) pending.delete(key);
      }

      async function claim(): Promise<WrongTracePreToolUseOutcome | undefined> {
        try {
          const inFlightRelease = releasingFor(counters).get(path);
          if (inFlightRelease) await settleWithin(inFlightRelease, CLAIM_SETTLE_MS);

          // Self-owner exemption: OUR OWN held lock (leaked by an interrupted
          // earlier edit) must not deny this session's retry. lock_owner from
          // the daemon's file-health response is compared against this pair's
          // owner identity by preflightFileEdit.
          const verdict = await preflightFileEdit(path, owner);
          if (verdict.kind === 'blocked') {
            const owner = verdict.risk.reasons.join('; ');
            emitSafe(emit, { kind: 'deny', path, reason: `WrongTrace lock: ${owner}` });
            return { action: 'deny', reason: `WrongTrace lock: ${owner}` };
          }

          // Allow — and claim the lock so peers see this edit in flight.
          const wt = await getWrongTrace();
          if (wt.isAvailable) {
            const res = await wt.lockFile(path, 'WrongStack edit in progress', {
              owner,
              ttlSeconds: 900,
            });
            if (res?.ok === true) {
              acquireLock(counters, key);
              bumpPathEpoch(counters, path);
              // Remember the identity this claim was actually acquired with —
              // the release-side owner-guard needs it (legacy post hooks are
              // built with an empty session identity and cannot re-derive it).
              claimedOwnerSetFor(counters).set(key, owner);
              emitSafe(emit, { kind: 'lock-acquired', path, owner });
            } else {
              // Peer grabbed it between the pre-flight and the claim (or our
              // own earlier leak still holds it — the exemption let us through).
              // Either way the file is being edited by someone: we proceed
              // without re-claiming; coordination stays advisory. The edit is
              // STILL an in-flight participant on this path, so count it —
              // otherwise this racer's postToolUse would decrement a sibling's
              // claim and release the daemon lock mid-edit (the refcount
              // contract: only the LAST finisher releases). No epoch bump: the
              // claim acquired nothing, so a finished owner's release must not
              // read it as a re-acquire and leave its lock to the TTL.
              acquireLock(counters, key);
              if (!claimedOwnerSetFor(counters).has(key)) {
                claimedOwnerSetFor(counters).set(key, owner);
              }
              racedSetFor(counters).add(key);
              emitSafe(emit, { kind: 'lock-conflict-race', path });
            }
          }

          if (verdict.risk && verdict.risk.band === 'fragile') {
            emitSafe(emit, { kind: 'allow-fragile', path, reasons: verdict.risk.reasons });
            return {
              action: 'allow',
              additionalContext: `WrongTrace: ${path} is fragile (${verdict.risk.reasons.join('; ')}). Prefer surgical AST diffs over rewrites.`,
            };
          }
          return { action: 'allow' };
        } catch {
          // Fail-open: coordination must never break the edit path.
          return undefined;
        }
      }
    },

    async postToolUse(input) {
      if (!EDIT_TOOLS.has(input.toolName ?? '')) return;
      const target = targetPathOf(input.toolInput);
      const path = target ? absoluteTarget(target, opts) : undefined;
      // Only release a lock THIS pair claimed — a shared (module-level) map
      // would let one executor free another's active lock. Reference counts:
      // the daemon unlock happens only when the LAST sibling release lands.
      if (!path) return;
      const key = claimKey(input, path, sessionId());
      const counters = countersFor(input);
      const inFlight = pendingFor(counters).get(key);
      if (inFlight) await settleWithin(inFlight, CLAIM_SETTLE_MS);
      if (!counters.has(key)) return;
      let shouldUnlock = false;
      releaseLock(counters, key, () => {
        shouldUnlock = true;
      });
      if (!shouldUnlock) return; // a sibling still holds this path
      const wasRaced = racedSetFor(counters).has(key);
      const recordedOwner = claimedOwnerSetFor(counters).get(key);
      const releaseEpoch = pathEpochFor(counters).get(path) ?? 0;
      racedSetFor(counters).delete(key);
      claimedOwnerSetFor(counters).delete(key);
      try {
        const wt = await getWrongTrace();
        if (wt.isAvailable) {
          // If a lock-conflict-race ever touched this path, count-zero does
          // NOT prove the daemon lock is ours — the claim went to a peer (or
          // never landed). Verify ownership against the daemon's file-health
          // before releasing, and never unlock a peer's lock. The expected
          // owner is the identity the claim was ACTUALLY acquired with
          // (recorded on acquire) — legacy post hooks are built with an
          // empty session identity and cannot re-derive it; only when no
          // acquisition was recorded do we fall back to the pair's session
          // id (pure self-leak cleanup).
          if (wasRaced) {
            // Every raced claim records its owner beside the raced flag (and both
            // are cleared together), so the fallback below is defensive only.
            /* v8 ignore next */
            const expectedOwner = recordedOwner ?? `wrongstack:${input.sessionId || sessionId()}`;
            const health = await wt.getFileHealth(path);
            if (health?.lock_owner !== expectedOwner) return; // not ours — TTL reaps
          }
          const inFlightAfter = pendingFor(counters).get(key);
          if (inFlightAfter) await settleWithin(inFlightAfter, CLAIM_SETTLE_MS);
          if (counters.has(key) || (pathEpochFor(counters).get(path) ?? 0) !== releaseEpoch) return; // re-acquired by a new preToolUse (same or another session) while awaiting
          const releasing = releasingFor(counters);
          let releaseSet = releasing.get(path);
          if (!releaseSet) {
            releaseSet = new Set<Promise<unknown>>();
            releasing.set(path, releaseSet);
          }
          const unlockWork = wt.unlockFile(path);
          releaseSet.add(unlockWork);
          let released: Awaited<typeof unlockWork>;
          try {
            released = await unlockWork;
          } finally {
            releaseSet.delete(unlockWork);
            if (releaseSet.size === 0) releasing.delete(path);
          }
          if (released !== null && released.ok !== false) {
            bumpPathEpoch(counters, path);
            // Emit lock-released only on a CONFIRMED daemon response —
            // mirroring lock-acquired's confirmed-emission rule. A failed
            // unlock (daemon offline mid-flight, HTTP 5xx/4xx, IPC
            // unreachable → null) must not record a release the daemon never
            // performed; the TTL backstop reaps the lock instead.
            emitSafe(emit, { kind: 'lock-released', path });
          }
        }
      } catch {
        // TTL backstop will reap it.
      }
    },
  };
}

// ── Legacy single-phase factories ─────────────────────────────────────────
// Old consumers register pre/post separately. They share the module-level
// reference-counted lock map, preserving the historical behaviour; new code
// should use `createWrongTraceHookPair` (per-runner scoping) instead.
//
// IMPORTANT: paired and legacy hooks use SEPARATE counters — a legacy
// postToolUse can never release a paired pair's claim (and vice versa). Do
// not mix the two styles for the same path in one process: the intended
// release would no-op and the daemon TTL would reap the lock.

const legacyLocks = newWrongTraceLockCounter();

export function createWrongTracePreToolUseHook(
  sessionId: () => string,
  opts?: WrongTraceHookOptions,
) {
  return createWrongTraceHookPair(sessionId, opts, legacyLocks).preToolUse;
}

export function createWrongTracePostToolUseHook(opts?: WrongTraceHookOptions) {
  // A post-only pair never claims, so its session id is asked for only by the
  // defensive owner fallback above.
  /* v8 ignore next */
  return createWrongTraceHookPair(() => '', opts, legacyLocks).postToolUse;
}
