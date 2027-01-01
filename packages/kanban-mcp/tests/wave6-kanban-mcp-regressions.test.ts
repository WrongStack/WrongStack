import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/main.js';

describe('Wave 6 kanban-mcp regressions (F1057)', () => {
  it('F1057: duplicate empty --token= fails closed by clearing httpToken and setting tokenMissing', () => {
    const res = parseArgs(['--token', 'first-secret', '--token=']);
    expect(res.tokenMissing).toBe(true);
    expect(res.httpToken).toBeUndefined();
  });
});
