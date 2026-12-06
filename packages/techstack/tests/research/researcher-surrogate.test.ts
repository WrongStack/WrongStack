import { describe, expect, it } from 'vitest';
import { createResearcher } from '../../src/research/researcher.js';
import { triageCandidates } from '../../src/research/triage.js';
import type { ResearchLlm, ResearchSearch } from '../../src/research/types.js';
import type { DependencyObservation } from '../../src/types.js';

/** A lone half of a surrogate pair: ill-formed UTF-16 that strict JSON parsers reject. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const dep: DependencyObservation = {
  id: 'dep-pkg',
  workspaceId: 'ws-1',
  ecosystem: 'npm',
  name: 'pkg',
  sourceType: 'registry',
  direct: true,
  scope: 'runtime',
  locked: '1.0.0',
  latestStable: '3.0.0',
  status: 'update_available_breaking',
  evidence: [],
};

describe('research prompt snippet truncation', () => {
  it('never cuts a search snippet in half through an emoji (320-char cap)', async () => {
    // truncate(snippet, 320) used `slice(0, 320)`: put the emoji's high half at index 319.
    const snippet = `${'s'.repeat(319)}😀 and the rest of the snippet`;
    const search: ResearchSearch = async () => [
      { title: 'Migration guide', url: 'https://example.com/migrate', snippet },
    ];
    const prompts: string[] = [];
    const llm: ResearchLlm = async (req) => {
      // The raw prompt string, not JSON.stringify(req): stringify turns a lone surrogate into an
      // ASCII `\ud83d` escape, which would hide exactly the defect under test.
      prompts.push(req.prompt);
      return JSON.stringify({ findings: [] });
    };
    const researcher = createResearcher({
      search,
      llm,
      now: () => new Date('2026-07-17T00:00:00.000Z'),
    });
    await researcher.research(triageCandidates([dep]));
    expect(prompts.length).toBeGreaterThan(0);
    const raw = prompts.join('\n');
    expect(raw).not.toMatch(LONE_SURROGATE);
    expect(raw).toContain(`${'s'.repeat(319)}…`);
  });
});
