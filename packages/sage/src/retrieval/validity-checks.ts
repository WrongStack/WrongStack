import type { Sage } from '../types.js';
import { snapshotMemoryEvidence } from './source-evidence.js';

export interface ValidityReview {
  observedRevision: number;
  checkedAt: string;
  applicability: 'unknown';
  checks: Array<{
    path: string;
    text: string;
    status: 'satisfied' | 'not_satisfied' | 'unknown';
    sourceHash?: string | undefined;
  }>;
}

/** Wall-clock bound for automatic injection: a model turn never waits on source I/O. */
const INJECTION_EVIDENCE_DEADLINE_MS = 250;

export interface ValidityCheckOptions {
  /**
   * Wall-clock deadline for the evidence snapshot. Defaults to the injection
   * bound. An explicit, user-requested review passes its own, much larger safety
   * deadline: it has no model turn to protect, and the injection bound reports
   * `unknown` for readable sources whenever the process stalls for 250ms, since
   * the deadline expires while the loop cannot deliver the finished reads.
   * `Number.POSITIVE_INFINITY` waits for the snapshot to finish.
   */
  deadlineMs?: number;
}

/** Ephemeral evidence, never persisted as truth. Injection waits are bounded. */
export async function checkInjectionValidity(
  memories: Sage[],
  root?: string,
  options: ValidityCheckOptions = {},
): Promise<Map<string, ValidityReview>> {
  const deadlineMs = options.deadlineMs ?? INJECTION_EVIDENCE_DEADLINE_MS;
  return new Map(
    await Promise.all(
      memories
        .filter((m) => m.validity)
        .map(async (memory) => {
          const review: ValidityReview = {
            observedRevision: memory.revision,
            checkedAt: new Date().toISOString(),
            applicability: 'unknown',
            checks: (memory.validity?.checks ?? []).map(({ path, text }) => ({
              path,
              text,
              status: 'unknown',
            })),
          };
          if (!root || !review.checks.length) return [memory.id, review] as const;
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const snapshot = Number.isFinite(deadlineMs)
              ? await Promise.race([
                  snapshotMemoryEvidence(root, memory),
                  new Promise<undefined>((resolve) => {
                    timer = setTimeout(() => resolve(undefined), Math.max(0, deadlineMs));
                    timer.unref?.();
                  }),
                ])
              : await snapshotMemoryEvidence(root, memory);
            if (snapshot)
              review.checks = (snapshot.validityChecks ?? []).map((check) => ({
                ...check,
                sourceHash: snapshot.files.find((f) => f.path === check.path)?.hash,
              }));
          } catch {
            /* Unreadable evidence stays unknown. */
          } finally {
            if (timer) clearTimeout(timer);
          }
          return [memory.id, review] as const;
        }),
    ),
  );
}
