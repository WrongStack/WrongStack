// ---------------------------------------------------------------------------
// Humanizers for agent events forwarded to Telegram.
//
// The host emits rich structured events; this module turns them into short,
// readable chat messages. Kept pure (no bot / IO) so it's trivially testable.
//
// Design rules for Telegram readability:
// - Start with an emoji status icon so the outcome is scannable.
// - Lead with the *headline* (what happened), then context, then stats.
// - Never embed raw JSON. Never concatenate object dumps.
// - Keep messages under 2000 chars so they fit one mobile screen.
// - Use emoji sparingly — status markers only, no decoration.
// - Run output through `redactSecrets` before formatting — a chat
//   notification is the highest-risk exfiltration surface for any token
//   that happens to land in tool output (see packages/telegram/src/redact.ts).
// ---------------------------------------------------------------------------

import { redactSecrets } from './redact.js';
import { sliceUtf16Safe, truncateForTelegram } from './text-format.js';

const DELEGATE_PREVIEW_LIMIT = 2_000;

// ---------------------------------------------------------------------------
// Payload types (subsets of core event shapes)
// ---------------------------------------------------------------------------

/** Subset of the core `delegate.completed` event payload we render. */
export interface DelegateCompletedLike {
  target: string;
  task: string;
  ok: boolean;
  status?: string | undefined;
  summary: string;
  durationMs: number;
  iterations: number;
  toolCalls: number;
  costUsd?: number | undefined;
  subagentId?: string | undefined;
}

/** Subset of core `tool.executed` event payload. */
export interface ToolExecutedLike {
  name: string;
  ok: boolean;
  durationMs: number;
  /** Raw tool output — only the first 300 chars are rendered. */
  output?: string | undefined;
}

/** Subset of core `session.ended` event payload (from Usage). */
export interface SessionEndedLike {
  id: string;
  inputTokens: number;
  outputTokens: number;
  cacheRead?: number | undefined;
  cacheWrite?: number | undefined;
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

/** Compact human duration: `42s`, `3m`, `1.5h`. */
export function fmtDuration(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
  // Promote on the ROUNDED value: 59.5 s is "1m", not "60s"; 59.5 min is "1.0h".
  const secs = Math.round(safeMs / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.round(safeMs / 60_000);
  if (mins < 60) return `${mins}m`;
  return `${(safeMs / 3_600_000).toFixed(1)}h`;
}

/**
 * Format a numeric count of tokens for human readability.
 * Uses comma-separated thousands: 1,234, 56,789.
 */
export function fmtTokens(n: number): string {
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '0';
}

function isJsonContainer(text: string): boolean {
  const first = text.trimStart()[0];
  if (first !== '{' && first !== '[') return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Try to render a tool's output as a short human-readable snippet.
 * Strips JSON braces/quoting from JSON containers, redacts secrets,
 * and shows up to three meaningful lines and ~300 chars.
 */
export function fmtToolOutput(raw: string | undefined): string {
  if (!raw) return '(no output)';
  const redacted = redactSecrets(raw).trim();
  // Detect JSON from the original input, but only format the redacted copy.
  const cleaned = isJsonContainer(raw)
    ? redacted
        .replace(/^[{[]\s*/, '') // strip leading JSON opening
        .replace(/\s*[}\]]$/, '') // strip trailing JSON closing
        .replace(/"([^"]+)":/g, '$1: ') // unquote JSON keys, add space for readability
        .replace(/\\n/g, '\n') // expand escaped newlines
        .replace(/\\"/g, '"') // expand escaped quotes
        .trim() || redacted
    : redacted;

  // Try to split into short lines; show the first 3 meaningful ones.
  const lines = cleaned.split('\n').filter((l) => l.trim().length > 0);
  let preview = lines.slice(0, 3).join('\n');
  if (lines.length > 3) preview += `\n… +${lines.length - 3} more lines`;
  // Surrogate-safe cut: a raw slice through an emoji leaves a lone surrogate.
  if (preview.length > 300) preview = `${sliceUtf16Safe(preview, 297)}…`;
  return preview;
}

// ---------------------------------------------------------------------------
// Event → message formatters
// ---------------------------------------------------------------------------

/**
 * Render a finished delegation as a readable Telegram message.
 *
 * Example:
 *   ✅ Delegate → bug-hunter · success
 *   Found 3 null-deref risks in auth.ts and patched the worst one…
 *   ⏱ 3m · 4 iter · 37 tools · 💲0.0820
 */
export function formatDelegateCompleted(e: DelegateCompletedLike): string {
  const icon = e.ok ? '✅' : '❌';
  const status = redactSecrets(e.status ?? (e.ok ? 'success' : 'failed'));
  const target = redactSecrets(e.target);
  const redactedTask = redactSecrets(e.task);
  const task = redactedTask.length > 160 ? `${sliceUtf16Safe(redactedTask, 159)}…` : redactedTask;

  // Prefer the host's one-line summary; fall back to echoing the task when a
  // failure produced no summary. Both go through `redactSecrets` — a
  // delegate summary can contain raw tool output that itself leaks tokens.
  const rawBody = e.summary?.trim() || `(no summary) — ${task}`;

  const iterations = Number.isFinite(e.iterations) && e.iterations > 0 ? e.iterations : 0;
  const toolCalls = Number.isFinite(e.toolCalls) && e.toolCalls > 0 ? e.toolCalls : 0;
  const stats = [`⏱ ${fmtDuration(e.durationMs)}`, `${iterations} iter`, `${toolCalls} tools`];
  if (typeof e.costUsd === 'number' && Number.isFinite(e.costUsd) && e.costUsd > 0) {
    stats.push(`💲${e.costUsd.toFixed(4)}`);
  }

  const footer = stats.join(' · ');
  // Leave room for the stats line before delivery truncates the whole message.
  const rawHeadline = `${icon} Delegate → ${target} · ${status}`;
  const maxHeadlineBudget = Math.max(1, DELEGATE_PREVIEW_LIMIT - footer.length - 4);
  const headline = truncateForTelegram(rawHeadline, maxHeadlineBudget);
  const bodyBudget = DELEGATE_PREVIEW_LIMIT - headline.length - footer.length - 2;
  const body = truncateForTelegram(redactSecrets(rawBody), bodyBudget);
  return [headline, body, footer].join('\n');
}

/**
 * Render a long-running tool execution notification.
 *
 * Example:
 *   ✅ bash completed in 45.2s
 *   pnpm test — 12 suites, 47 tests passed
 *   …
 */
export function formatToolExecuted(e: ToolExecutedLike): string {
  const icon = e.ok ? '✅' : '❌';
  const safeMs = Number.isFinite(e.durationMs) && e.durationMs > 0 ? e.durationMs : 0;
  const sec = (safeMs / 1000).toFixed(1);
  const headline = `${icon} ${e.name} completed in ${sec}s`;

  const output = fmtToolOutput(e.output);
  // Only include output if it's short enough to be readable on mobile
  if (output === '(no output)') return headline;
  return `${headline}\n${output}`;
}

/**
 * Render a session-end notification.
 *
 * Example:
 *   🏁 Session sess_abcd ended
 *   ⬇ 8,234 in · ⬆ 3,456 out · 11,690 total
 *   Cache: 1,200 read · 800 written
 */
export function formatSessionEnded(e: SessionEndedLike): string {
  const id = e.id.length > 8 ? sliceUtf16Safe(e.id, 8) : e.id;
  const inputTokens = Number.isFinite(e.inputTokens) && e.inputTokens > 0 ? e.inputTokens : 0;
  const outputTokens = Number.isFinite(e.outputTokens) && e.outputTokens > 0 ? e.outputTokens : 0;
  const total = inputTokens + outputTokens;

  const lines = [
    `🏁 Session ${id} ended`,
    `⬇ ${fmtTokens(inputTokens)} in · ⬆ ${fmtTokens(outputTokens)} out · ${fmtTokens(total)} total`,
  ];

  // Show cache stats when available
  const cacheRead =
    typeof e.cacheRead === 'number' && Number.isFinite(e.cacheRead) && e.cacheRead > 0
      ? e.cacheRead
      : 0;
  const cacheWrite =
    typeof e.cacheWrite === 'number' && Number.isFinite(e.cacheWrite) && e.cacheWrite > 0
      ? e.cacheWrite
      : 0;
  if (cacheRead > 0 || cacheWrite > 0) {
    const parts: string[] = [];
    if (cacheRead > 0) parts.push(`${fmtTokens(cacheRead)} cache read`);
    if (cacheWrite > 0) parts.push(`${fmtTokens(cacheWrite)} cache written`);
    if (parts.length > 0) lines.push(`📦 ${parts.join(' · ')}`);
  }

  return lines.join('\n');
}
