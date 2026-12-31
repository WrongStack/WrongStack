/**
 * loop-breaker plugin — detects runaway tool-call loops and breaks them.
 *
 * Agents occasionally get stuck re-issuing the same tool call with the
 * same input (a failing bash command retried forever, re-reading the
 * same file, re-writing identical content). Each repeat burns tokens
 * and wall-clock without making progress. This plugin fingerprints
 * every tool call (`toolName` + canonicalized input JSON) via a
 * `PreToolUse '*'` hook and tracks consecutive repeats:
 *
 *  - at `warnAfter` repeats  → inject `additionalContext` telling the
 *    model it is looping and should change approach
 *  - at `blockAfter` repeats → block the call outright with a clear
 *    reason (unless `mode: 'warn'`)
 *
 * Any *different* call resets the streak, so normal workflows (many
 * distinct reads/edits) are never touched. A small LRU of recent
 * fingerprints also catches A-B-A-B oscillation loops.
 *
 * Config (`config.extensions['loop-breaker']`):
 *
 * ```jsonc
 * {
 *   "enabled": true,
 *   "mode": "block",        // "block" (default) | "warn"
 *   "warnAfter": 3,                // consecutive identical calls before warning
 *   "blockAfter": 5,               // consecutive identical calls before blocking
 *   "oscillationWindow": 8,        // recent-call window for A-B-A-B detection
 *   "maxSteps": 0,                 // unlimited by default; positive values opt into a cap
 *   "noDiffWarnAfter": 6,          // edit/write steps that leave the file unchanged before warning
 *   "noDiffBlockAfter": 10,        // edit/write steps that leave the file unchanged before blocking
 *   "repeatedErrorWarnAfter": 2,   // same tool error before warning
 *   "repeatedErrorBlockAfter": 3,  // same tool error before blocking
 *   "ignoreTools": []              // tool names exempt from loop detection
 * }
 * ```
 *
 * Opt in with `"enabled": true` in `config.extensions['loop-breaker']`.
 *
 * @public
 */
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Canonicalize a tool input to a stable string: object keys are sorted
 * recursively so `{a:1,b:2}` and `{b:2,a:1}` produce the same
 * fingerprint. Non-serializable inputs fall back to String().
 */
export function canonicalize(value: unknown): string {
  try {
    return JSON.stringify(sortKeys(value));
  } catch {
    return String(value);
  }
}

/**
 * Depth beyond which nested values are summarised rather than walked.
 * Tool inputs are shallow in practice; this only bounds pathological ones.
 */
export const CANONICALIZE_MAX_DEPTH = 12;

/**
 * Key-sorted deep copy, used to give equivalent tool inputs the same
 * fingerprint regardless of key order.
 *
 * Bounded on both depth and cycles. Unbounded recursion here was not
 * merely a crash risk: a circular or very deep input blew the stack, the
 * caller caught the `RangeError`, and fell back to `String(value)` —
 * which is `"[object Object]"` for *every* such input. All of them then
 * fingerprinted identically, and loop-breaker saw a repeat loop that was
 * not happening. A false positive here interrupts the agent, so the
 * fingerprint has to stay discriminating even for awkward inputs.
 */
export function sortKeys(value: unknown, depth = 0, seen: Set<object> = new Set()): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value as object)) return '[circular]';
  if (depth >= CANONICALIZE_MAX_DEPTH) {
    // Keep the subtree discriminating: a fixed marker made every input that
    // differed only below this depth fingerprint identically — a false repeat
    // loop. Unsorted keys here can only miss a repeat, never invent one.
    try {
      return `[deep:${JSON.stringify(value)}]`;
    } catch {
      return Array.isArray(value) ? `[array:${value.length}]` : '[deep-object]';
    }
  }
  seen.add(value as object);
  try {
    if (Array.isArray(value)) {
      return value.map((v) => sortKeys(v, depth + 1, seen));
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      Object.defineProperty(out, key, {
        value: sortKeys((value as Record<string, unknown>)[key], depth + 1, seen),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return out;
  } finally {
    // Leave the node once its subtree is done: a value that legitimately
    // appears twice in sibling branches is not a cycle, and collapsing it
    // to a marker would make two genuinely different inputs look alike.
    seen.delete(value as object);
  }
}

export function fingerprint(toolName: string, toolInput: unknown): string {
  return `${toolName}\u0000${canonicalize(toolInput)}`;
}

/**
 * Detect an A-B-A-B oscillation: the window alternates between exactly
 * two fingerprints for its entire length. Requires a full window.
 */
export function isOscillating(recent: string[], windowSize: number): boolean {
  if (!Number.isFinite(windowSize) || windowSize < 2 || recent.length < windowSize) return false;
  const window = recent.slice(-windowSize);
  const unique = new Set(window);
  if (unique.size !== 2) return false;
  for (let i = 2; i < window.length; i++) {
    if (window[i] !== window[i - 2]) return false;
  }
  return window[0] !== window[1];
}

/** Larger files are not worth reading after every edit; they are not followed. */
const MAX_FOLLOWED_FILE_BYTES = 32 * 1024 * 1024;

/**
 * Fingerprint of the file an edit or write just touched: its path and its whole
 * content. Two equal ones in a row mean the step changed nothing.
 *
 * This used to compare `git diff` output. That took up to four git processes
 * after every edit, and on a busy machine they ran into the hook's time limit:
 * each edit then waited two seconds and the check never ran.
 *
 * Null when the file cannot be read (deleted, too large): the step is not judged.
 */
export async function fileFingerprint(
  cwd: string,
  targetPath: string,
  signal: AbortSignal,
): Promise<string | null> {
  const file = resolve(cwd, targetPath);
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_FOLLOWED_FILE_BYTES) return null;
    const content = await readFile(file, { signal });
    return createHash('sha256').update(file).update('\0').update(content).digest('hex');
  } catch (err) {
    if (signal.aborted) throw err;
    return null;
  }
}

export function normalizeError(content: string): string {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 12)
    .join('\n')
    .replace(/\b\d{2,}\b/g, '<n>')
    .slice(0, 1_000);
}
