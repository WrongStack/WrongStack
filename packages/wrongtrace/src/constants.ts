/**
 * Default per-call transport timeout (ms) shared by every request surface in
 * this adapter. `httpJson` (client.ts) and `createMcpTransport` (mcp.ts) both
 * default their per-call bound to this single value, so a slow daemon can
 * never add latency surprises to the edit path (see the hooks.ts failure
 * philosophy: coordination is an optimization, never a hard dependency).
 *
 * One source of truth instead of mirroring literals that can drift apart —
 * tuning the ceiling once adjusts every transport surface.
 */
export const DEFAULT_TRANSPORT_TIMEOUT_MS = 4_000;

/** Largest delay `setTimeout` honours; anything above it fires immediately. */
export const MAX_TIMER_MS = 2_147_483_647;

/**
 * Turn a caller-supplied timeout into a delay `setTimeout` will honour:
 * finite values are clamped into [0, MAX_TIMER_MS], +Infinity means "as long
 * as a timer can wait", and anything else (NaN, -Infinity) takes `fallback`.
 */
export function clampTimerMs(raw: number, fallback: number): number {
  if (Number.isFinite(raw)) return Math.min(Math.max(0, raw), MAX_TIMER_MS);
  return raw === Number.POSITIVE_INFINITY ? MAX_TIMER_MS : fallback;
}
