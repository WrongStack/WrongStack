import { describe, expect, it } from 'vitest';
import { validateProjectAgentConfig } from '../src/project-agent-config-validation.js';

describe('validateProjectAgentConfig dispatch override', () => {
  it('accepts a summary and keyword list and trims the summary', () => {
    const cfg = validateProjectAgentConfig({
      dispatch: { summary: '  Owns vector search.  ', keywords: ['embedding', 'vector index'] },
    });
    expect(cfg.dispatch).toEqual({
      summary: 'Owns vector search.',
      keywords: ['embedding', 'vector index'],
    });
  });

  it('rejects empty summaries, non-string keywords and unknown fields', () => {
    expect(() => validateProjectAgentConfig({ dispatch: { summary: '  ', keywords: [] } })).toThrow(
      /dispatch\.summary/,
    );
    expect(() => validateProjectAgentConfig({ dispatch: { summary: 'x', keywords: [7] } })).toThrow(
      /dispatch\.keywords/,
    );
    expect(() =>
      validateProjectAgentConfig({ dispatch: { summary: 'x', keywords: [], phase: 'build' } }),
    ).toThrow(/Unknown project agent dispatch field/);
  });
});

describe('validateProjectAgentConfig cwd boundary', () => {
  it('rejects NUL bytes in cwd', () => {
    expect(() => validateProjectAgentConfig({ cwd: 'packages/cli\0/evil' })).toThrow(
      /must stay inside the assigned checkout/i,
    );
    expect(() => validateProjectAgentConfig({ cwd: '\0packages/cli' })).toThrow(
      /must stay inside the assigned checkout/i,
    );
  });
});
