import type { MemoryEvidenceSnapshot } from '@wrongstack/fleet';
import { parseMemoryCompanionVerdict } from '@wrongstack/fleet';
import { describe, expect, it } from 'vitest';

const quote = 'export const retryQuota = 3;';
const snapshot: MemoryEvidenceSnapshot = {
  fingerprint: 'hash1',
  files: [{ path: 'src/retry.ts', hash: 'sha', text: quote }],
  unavailable: [],
  changedAnchor: false,
};
const bundledClaim = 'Transport retries have no quota. The retry backoff is always 250ms.';
const claimSlice = 'Transport retries have no quota.';
const otherSlice = 'The retry backoff is always 250ms.';
const fullEvidence = [{ path: 'src/retry.ts', quote }];

describe('Memory Companion claim-level coverage gate', () => {
  it('keeps supported when every claim slice is covered and source-backed', () => {
    const verdict = parseMemoryCompanionVerdict(
      JSON.stringify({
        verdict: 'supported',
        summary: 'Both sentences hold in the excerpt.',
        evidence: fullEvidence,
        claims: [
          { claim: claimSlice, verdict: 'supported', evidence: fullEvidence },
          { claim: otherSlice, verdict: 'supported', evidence: fullEvidence },
        ],
      }),
      snapshot,
      bundledClaim,
    );
    expect(verdict?.verdict).toBe('supported');
    expect(verdict?.claims).toHaveLength(2);
  });

  it('requires a separate citation for each repeated sentence', () => {
    const claim = { claim: claimSlice, verdict: 'supported', evidence: fullEvidence };
    const review = (count: number) =>
      parseMemoryCompanionVerdict(
        JSON.stringify({
          verdict: 'supported',
          summary: 'Repeated quota claim.',
          evidence: fullEvidence,
          claims: Array.from({ length: count }, () => claim),
        }),
        snapshot,
        `${claimSlice} ${claimSlice}`,
      );
    expect(review(1)?.verdict).toBe('partially-supported');
    expect(review(2)?.verdict).toBe('supported');
  });

  it('downgrades supported that covers only the first of two claims', () => {
    const verdict = parseMemoryCompanionVerdict(
      JSON.stringify({
        verdict: 'supported',
        summary: 'Only the quota sentence is checked.',
        evidence: fullEvidence,
        claims: [{ claim: claimSlice, verdict: 'supported', evidence: fullEvidence }],
      }),
      snapshot,
      bundledClaim,
    );
    expect(verdict?.verdict).toBe('partially-supported');
  });

  it('does not count a shared term as coverage of two distinct claims', () => {
    const result = parseMemoryCompanionVerdict(
      JSON.stringify({
        verdict: 'supported',
        summary: 'Quota checked.',
        evidence: fullEvidence,
        claims: [{ claim: 'quota', verdict: 'supported', evidence: fullEvidence }],
      }),
      snapshot,
      'A quota applies. The quota resets daily.',
    );
    expect(result?.verdict).toBe('partially-supported');
  });

  it('downgrades blanket supported with an unsupported claim slice', () => {
    const verdict = parseMemoryCompanionVerdict(
      JSON.stringify({
        verdict: 'supported',
        summary: 'Mixed support.',
        evidence: fullEvidence,
        claims: [
          { claim: claimSlice, verdict: 'supported', evidence: fullEvidence },
          { claim: otherSlice, verdict: 'unsupported', evidence: [] },
        ],
      }),
      snapshot,
      bundledClaim,
    );
    expect(verdict?.verdict).toBe('partially-supported');
    expect(verdict?.claims?.[1]?.verdict).toBe('unsupported');
  });

  it('downgrades multi-sentence supported with omitted claims coverage', () => {
    const verdict = parseMemoryCompanionVerdict(
      JSON.stringify({
        verdict: 'supported',
        summary: 'Claims omitted entirely.',
        evidence: fullEvidence,
      }),
      snapshot,
      bundledClaim,
    );
    expect(verdict?.verdict).toBe('partially-supported');
    expect(verdict?.claims).toBeUndefined();
  });

  it('keeps the legacy single-claim supported without a claims array', () => {
    const verdict = parseMemoryCompanionVerdict(
      JSON.stringify({
        verdict: 'supported',
        summary: 'One sentence, fully backed.',
        evidence: fullEvidence,
      }),
      snapshot,
      claimSlice,
    );
    expect(verdict?.verdict).toBe('supported');
  });

  it('rejects fabricated claim slices that are not substrings of the historical claim', () => {
    const verdict = parseMemoryCompanionVerdict(
      JSON.stringify({
        verdict: 'supported',
        summary: 'Fabricated slice.',
        evidence: fullEvidence,
        claims: [
          { claim: 'This sentence never existed.', verdict: 'supported', evidence: fullEvidence },
        ],
      }),
      snapshot,
      bundledClaim,
    );
    expect(verdict).toBeUndefined();
  });
});
