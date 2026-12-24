import type { KanbanAgentAssignment } from '../types.js';

export const STAMPLESS_ASSIGNMENT_STALE_MS = 10 * 60 * 1000;

/**
 * An unparseable expiry (a worker heartbeat wrote `"in 5 minutes"`) compared
 * as NaN and never expired, wedging the task in `running` for good: fail closed.
 */
export function isLeaseExpired(expiresAt: string | undefined, now: string): boolean {
  if (expiresAt === undefined) return false;
  const expiresMs = Date.parse(expiresAt);
  const parsedNow = Date.parse(now);
  const nowMs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
  return !Number.isFinite(expiresMs) || expiresMs <= nowMs;
}

/**
 * Expiry of `previous`'s lease when it is renewed at `heartbeatAt` for its own
 * length. Never earlier than the current expiry; `undefined` (leave it as it
 * is) without a lease or when a timestamp does not parse.
 */
export function renewedLeaseExpiry(
  previous: KanbanAgentAssignment,
  heartbeatAt: string,
): string | undefined {
  if (previous.leaseExpiresAt === undefined) return undefined;
  const expiresMs = Date.parse(previous.leaseExpiresAt);
  const lengthMs = expiresMs - Date.parse(previous.heartbeatAt ?? previous.claimedAt ?? '');
  const renewedMs = Date.parse(heartbeatAt) + lengthMs;
  if (!Number.isFinite(renewedMs) || lengthMs <= 0 || renewedMs <= expiresMs) return undefined;
  return new Date(renewedMs).toISOString();
}

/** Shared by recovery, claiming and queue classification; timestamps are instants. */
export function isAssignmentStale(
  assignment: KanbanAgentAssignment | undefined,
  now: string,
): boolean {
  if (!assignment || (assignment.status !== 'queued' && assignment.status !== 'running'))
    return false;
  const lastSignalAt = assignment.heartbeatAt ?? assignment.claimedAt;
  // Same unparseable-`now` fallback as isLeaseExpired: NaN never compared as
  // stale, so a silent stampless worker was never recovered (F3000).
  const parsedNow = Date.parse(now);
  const nowMs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const stamplessAndSilent =
    assignment.leaseExpiresAt === undefined &&
    (lastSignalAt === undefined ||
      !Number.isFinite(Date.parse(lastSignalAt)) ||
      nowMs - Date.parse(lastSignalAt) >= STAMPLESS_ASSIGNMENT_STALE_MS);
  return isLeaseExpired(assignment.leaseExpiresAt, now) || stamplessAndSilent;
}
