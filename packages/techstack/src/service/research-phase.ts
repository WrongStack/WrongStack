import { triageCandidates } from '../research/triage.js';
import type { ResearchPartial, TechStackResearcher } from '../research/types.js';
import type { Finding, Snapshot } from '../types.js';

export interface ResearchPhaseOptions {
  readonly researcher?: TechStackResearcher | undefined;
  readonly researchLimit?: number | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?:
    | ((phase: 'researching' | 'synthesizing', completed: number, total: number) => void)
    | undefined;
  readonly onPartial?: ((partial: ResearchPartial) => void) | undefined;
}

export async function runResearchPhase(
  snapshot: Snapshot,
  options: ResearchPhaseOptions = {},
): Promise<Snapshot> {
  if (options.signal?.aborted) return snapshot;
  if (!options.researcher) return { ...snapshot, researchOutcome: 'unavailable' };
  const candidates = triageCandidates(snapshot.dependencies, { limit: options.researchLimit });
  if (!candidates.length) return { ...snapshot, researchOutcome: 'empty' };
  let partial = false;
  options.onProgress?.('researching', 0, candidates.length);
  let findings: readonly Finding[];
  try {
    findings = await options.researcher.research(candidates, {
      signal: options.signal,
      onIncomplete: () => {
        partial = true;
      },
      onProgress: (completed, total) => options.onProgress?.('researching', completed, total),
      onPartial: options.onPartial,
    });
  } catch {
    return options.signal?.aborted ? snapshot : { ...snapshot, researchOutcome: 'failed' };
  }
  if (options.signal?.aborted) return snapshot;
  options.onProgress?.('synthesizing', 1, 1);
  return {
    ...snapshot,
    researchOutcome: partial ? 'partial' : 'completed',
    findings: [
      ...snapshot.findings,
      ...findings.map((f) => ({ ...f, origin: 'research' as const })),
    ],
  };
}
