import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/cli.js';
import { proposalOnlyCandidatesTool } from '../src/policy.js';

describe('Wave 7 sage-mcp regressions (F1065, F1070)', () => {
  it('F1065: duplicate empty --token= fails closed by clearing httpToken and setting tokenMissing', () => {
    const res = parseArgs(['--token', 'first-secret', '--token=']);
    expect(res.tokenMissing).toBe(true);
    expect(res.httpToken).toBeUndefined();
  });

  it('F1070: proposalOnlyCandidatesTool.validate returns error array on null input instead of throwing', () => {
    const narrowed = proposalOnlyCandidatesTool({
      name: 'sage_candidates',
      description: 'd',
      inputSchema: { type: 'object', properties: { action: { type: 'string' } } },
      execute: async () => ({ ok: true }),
    } as never);
    const errs = narrowed.validate?.(null as never);
    expect(Array.isArray(errs)).toBe(true);
    expect(errs?.length).toBeGreaterThan(0);
  });
});
