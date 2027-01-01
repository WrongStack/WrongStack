import { describe, expect, it } from 'vitest';
import { isNativeAuditAvailable } from '../src/advisory/native-audit.js';
import { classifyStatus } from '../src/policy/status.js';
import { retryAfterMs } from '../src/registry/http-fetch.js';
import { parentEvidence } from '../src/service/release-evidence.js';

describe('Wave 12C techstack regressions (F1171-F1174)', () => {
  it('F1171: retryAfterMs rejects whitespace-only headers, overflow, and non-finite now', () => {
    expect(retryAfterMs({ 'retry-after': '5' })).toBe(5000);
    expect(retryAfterMs({ 'retry-after': '   ' })).toBeUndefined();
    expect(retryAfterMs({ 'retry-after': '1e308' })).toBeUndefined();
    expect(
      retryAfterMs({ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }, Number.NaN),
    ).toBeUndefined();
  });

  it('F1172: classifyStatus normalizes leading v before crossesCompatibilityAxis', () => {
    expect(
      classifyStatus(
        {
          name: 'github.com/foo/bar',
          sourceType: 'registry',
          status: 'current',
          locked: '1.0.0',
        } as never,
        { latestStable: 'v1.2.0' } as never,
      ),
    ).toBe('unknown');
  });

  it('F1173: isNativeAuditAvailable returns false without invoking runner for unsupported ecosystems', async () => {
    let invoked = 0;
    const ok = await isNativeAuditAvailable('dart', (async () => {
      invoked++;
      return { status: 0, stdout: '', stderr: '' };
    }) as never);
    expect(ok).toBe(false);
    expect(invoked).toBe(0);
  });

  it('F1174: parentEvidence skips uncomparable non-semver floors instead of throwing', () => {
    const parentRow = {
      id: 'p1',
      name: 'parent-pkg',
      direct: true,
      workspaceId: 'ws1',
      ecosystem: 'npm',
      advisory: 'none',
    };
    const childRow = {
      id: 'c1',
      name: 'child-pkg',
      direct: false,
      workspaceId: 'ws1',
      ecosystem: 'npm',
      parentIds: ['p1'],
    };
    const catalogs = new Map([
      ['p1', [{ version: '2.0.0', dependencies: { 'child-pkg': '1.2.3' } }]],
      ['c1', [{ version: '1.2.3' }]],
    ]);
    expect(() =>
      parentEvidence(
        [parentRow, childRow] as never,
        catalogs as never,
        new Map([['c1', 'non-semver-tag']]),
      ),
    ).not.toThrow();
  });
});
