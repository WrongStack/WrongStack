import { describe, expect, it } from 'vitest';
import { evaluateMemory } from '../src/triage/llm-evaluator.js';
import { detectMerges } from '../src/triage/merge-detection.js';
import type { Sage } from '../src/types.js';

/** A lone half of a surrogate pair: ill-formed UTF-16 that strict JSON parsers reject. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function mem(id: string, text: string, overrides: Partial<Sage> = {}): Sage {
  return {
    id,
    revision: 1,
    scope: 'project',
    kind: 'fact',
    status: 'active',
    text,
    importance: 0.5,
    confidence: 0.8,
    freshness: 1,
    tags: [],
    anchors: [],
    sources: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const score = {
  total: 40,
  usage: 0,
  freshness: 0,
  anchors: 0,
  importance: 0,
  confidence: 0,
} as never;

describe('sage triage prompts never contain a lone surrogate', () => {
  it('evaluateMemory: the 300-char TEXT line is cut on a code point boundary', async () => {
    // truncate(text, 300) used `slice(0, 297)`: the emoji's high half sits at index 296.
    const text = `${'a'.repeat(296)}😀 trailing words that get cut`;
    let userPrompt = '';
    await evaluateMemory(mem('m1', text), score, async (_system, user) => {
      userPrompt = user;
      return '3 | fine';
    });
    expect(userPrompt).toContain('TEXT: "');
    expect(userPrompt).not.toMatch(LONE_SURROGATE);
  });

  it('detectMerges: the 250-char A/B lines are cut on a code point boundary', async () => {
    // truncate(text, 250) used `slice(0, 247)`: the emoji's high half sits at index 246.
    const body = `${'b'.repeat(246)}😀 shared words that make the pair a merge candidate`;
    const shared = [{ type: 'file' as const, path: 'src/shared.ts' }];
    const prompts: string[] = [];
    await detectMerges(
      [mem('a', `${body} one`, { anchors: shared }), mem('b', `${body} two`, { anchors: shared })],
      async (_system, user) => {
        prompts.push(user);
        return 'NO';
      },
    );
    // A shared file anchor makes the pair a merge candidate, so the LLM stage must have run.
    expect(prompts.length).toBeGreaterThan(0);
    for (const p of prompts) expect(p).not.toMatch(LONE_SURROGATE);
  });
});
