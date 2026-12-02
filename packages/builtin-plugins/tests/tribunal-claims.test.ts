import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseTribunalCandidates,
  parseTribunalVerdicts,
  toTribunalFindings,
} from '../src/index.js';
import { JsonlFindingStore } from '../src/review-finding-store.js';
import { computeFindingFingerprint } from '../src/review-finding-types.js';
import { extractJsonWithArray } from '../src/tribunal/claims.js';
import { annotatePatchLines } from '../src/tribunal/task.js';

const SCENARIO = 'divide(1, 0) returns Infinity instead of throwing the documented "zero" error';

const origin = {
  reportId: 'r-1',
  sessionId: 's-1',
  agentId: 'tribunal',
  reviewerModel: 'p/reviewer',
};

describe('extractJsonWithArray', () => {
  it('takes the last object carrying the key, past prose and fences', () => {
    const text = [
      'I looked at {"note": "braces in prose"} and decided.',
      '```json',
      '{"candidates": [{"title": "a \\"quoted\\" } brace"}]}',
      '```',
    ].join('\n');
    expect(extractJsonWithArray(text, 'candidates')).toEqual({
      candidates: [{ title: 'a "quoted" } brace' }],
    });
  });

  it('takes the last fenced block when a reply contains multiple fenced JSON blocks', () => {
    const text = [
      'Initial draft:',
      '```json',
      '{"candidates": [{"title": "draft-1"}]}',
      '```',
      'Final answer:',
      '```json',
      '{"candidates": [{"title": "final-2"}]}',
      '```',
    ].join('\n');
    expect(extractJsonWithArray(text, 'candidates')).toEqual({
      candidates: [{ title: 'final-2' }],
    });
  });

  it('returns null when no object carries the array', () => {
    expect(extractJsonWithArray('{"findings": []}', 'candidates')).toBeNull();
    expect(extractJsonWithArray('no json here', 'candidates')).toBeNull();
  });
});

describe('parseTribunalCandidates', () => {
  it('keeps claims with a concrete scenario and rejects the rest with a reason', () => {
    const parsed = parseTribunalCandidates(
      JSON.stringify({
        candidates: [
          {
            title: 'zero guard removed',
            file: './packages\\math\\src\\divide.ts',
            line: 2,
            severity: 'HIGH',
            category: 'bug',
            failure_scenario: SCENARIO,
            evidence: 'return a / b;',
          },
          { title: 'vague', file: 'x.ts', failure_scenario: 'might break' },
          { title: 'no file', failure_scenario: SCENARIO },
          'not an object',
          {
            title: 'odd enums',
            file: 'y.ts',
            severity: 'urgent',
            category: 'style',
            failureScenario: SCENARIO,
            line: -3,
          },
        ],
      }),
    );
    expect(parsed.structured).toBe(true);
    expect(parsed.candidates).toEqual([
      {
        id: 'C1',
        title: 'zero guard removed',
        file: 'packages/math/src/divide.ts',
        line: 2,
        severity: 'high',
        category: 'bug',
        failureScenario: SCENARIO,
        evidence: 'return a / b;',
      },
      {
        id: 'C2',
        title: 'odd enums',
        file: 'y.ts',
        severity: 'medium',
        category: 'other',
        failureScenario: SCENARIO,
      },
    ]);
    expect(parsed.rejected.map((r) => r.reason)).toEqual([
      'missing or too-short failure_scenario',
      'missing file',
      'not an object',
    ]);
  });

  it('reports an unstructured reply instead of an empty clean review', () => {
    expect(parseTribunalCandidates('Looks good to me!')).toEqual({
      candidates: [],
      rejected: [],
      structured: false,
    });
  });
});

describe('parseTribunalVerdicts', () => {
  it('keeps the first valid verdict per known id', () => {
    const parsed = parseTribunalVerdicts(
      JSON.stringify({
        verdicts: [
          { id: 'C1', verdict: 'Confirmed', reason: 'no guard remains' },
          { id: 'C1', verdict: 'refuted', reason: 'duplicate' },
          { id: 'C9', verdict: 'confirmed' },
          { id: 'C2', verdict: 'maybe' },
          { id: 'C3', verdict: 'refuted', reason: 'caller checks b' },
        ],
      }),
      new Set(['C1', 'C2', 'C3']),
    );
    expect([...parsed.verdicts.values()]).toEqual([
      { id: 'C1', verdict: 'confirmed', reason: 'no guard remains' },
      { id: 'C3', verdict: 'refuted', reason: 'caller checks b' },
    ]);
  });
});

describe('toTribunalFindings', () => {
  const candidate = (id: string, severity: 'high' | 'low', title: string) => ({
    id,
    title,
    file: 'src/a.ts',
    line: 3,
    severity,
    category: 'bug' as const,
    failureScenario: SCENARIO,
  });

  it('drops refuted and unjudged claims and orders by evidence, then severity', () => {
    const findings = toTribunalFindings(
      [
        {
          candidate: candidate('C1', 'low', 'confirmed low'),
          verdict: { id: 'C1', verdict: 'confirmed', reason: 'traced' },
        },
        {
          candidate: candidate('C2', 'high', 'plausible high'),
          verdict: { id: 'C2', verdict: 'plausible', reason: '' },
        },
        {
          candidate: candidate('C3', 'high', 'refuted'),
          verdict: { id: 'C3', verdict: 'refuted', reason: 'guarded' },
        },
        { candidate: candidate('C4', 'high', 'unjudged') },
      ],
      origin,
      { verifierModel: 'q/verifier', now: new Date('2026-12-01T00:00:00Z') },
    );
    expect(findings.map((f) => [f.title, f.evidence?.tier, f.confidence])).toEqual([
      ['confirmed low', 'confirmed', 'high'],
      ['plausible high', 'plausible', 'medium'],
    ]);
    expect(findings[0]).toMatchObject({
      source: 'tribunal',
      status: 'active',
      location: { file: 'src/a.ts', line: 3 },
      fingerprint: computeFindingFingerprint('src/a.ts', 3, 'confirmed low'),
      evidence: { verifierModel: 'q/verifier', verdictReason: 'traced', failureScenario: SCENARIO },
      originReport: origin,
      createdAt: '2026-12-01T00:00:00.000Z',
    });
  });
});

describe('annotatePatchLines', () => {
  it('numbers added and context lines by their head-side position', () => {
    const patch = [
      'diff --git a/x b/x',
      '@@ -10,3 +20,3 @@ fn',
      ' keep',
      '-old',
      '+new',
      ' tail',
    ].join('\n');
    expect(annotatePatchLines(patch).split('\n')).toEqual([
      'diff --git a/x b/x',
      '@@ -10,3 +20,3 @@ fn',
      '   20 |  keep',
      '      | -old',
      '   21 | +new',
      '   22 |  tail',
    ]);
  });
});

describe('JsonlFindingStore relink', () => {
  it('keeps Tribunal evidence when it re-finds a stored Chimera finding', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tribunal-store-'));
    try {
      const store = new JsonlFindingStore(dir);
      const [tribunal] = toTribunalFindings(
        [
          {
            candidate: {
              id: 'C1',
              title: 'zero guard removed',
              file: 'src/a.ts',
              line: 3,
              severity: 'high',
              category: 'bug',
              failureScenario: SCENARIO,
            },
            verdict: { id: 'C1', verdict: 'confirmed', reason: 'traced' },
          },
        ],
        origin,
      );
      const chimera = {
        ...tribunal!,
        id: 'chimera-1',
        source: 'auto' as const,
        evidence: undefined,
      };
      const ctx = { sessionId: 's', reportId: 'r', agentId: 'a', model: 'm' };
      await store.upsert([chimera], ctx);
      expect((await store.upsert([tribunal!], ctx)).relinked).toBe(1);
      const stored = await store.get('chimera-1');
      expect(stored?.evidence?.tier).toBe('confirmed');
      expect(stored?.source).toBe('auto');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
