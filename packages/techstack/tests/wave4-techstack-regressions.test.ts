import { describe, expect, it } from 'vitest';
import { selectCorrection } from '../src/policy/correction.js';
import { readReleases } from '../src/registry/releases.js';

describe('Wave 4 techstack regressions (F969, F970)', () => {
  it('F969: omits null/missing ruby_version instead of dropping release', () => {
    const res = readReleases('ruby', 'rack', [
      { number: '3.0.0', platform: 'ruby', ruby_version: null },
    ] as unknown as Record<string, unknown>);
    expect(res).toHaveLength(1);
    expect(res[0]?.version).toBe('3.0.0');
  });

  it('F970: Ruby 0.x pessimistic constraint ~> 0.8 permits 0.9.0 (< 1.0.0)', () => {
    const res = selectCorrection(
      {
        id: 'd1',
        workspaceId: 'w1',
        ecosystem: 'ruby',
        name: 'foo',
        sourceType: 'registry',
        direct: true,
        scope: 'runtime',
        status: 'vulnerable',
        locked: '0.8.1',
        requested: '~> 0.8',
        evidence: [],
      } as never,
      ['0.9.0'],
      ['0.8.1', '0.9.0'],
    );
    expect(res).toBe('0.9.0');
  });
});
