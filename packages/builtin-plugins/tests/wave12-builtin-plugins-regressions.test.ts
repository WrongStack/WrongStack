import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyFindingsAgainstDisk } from '../src/review-finding-verification.js';
import { truncatePatch } from '../src/tribunal/changeset.js';

describe('Wave 12D builtin-plugins regressions (F1190, F1194)', () => {
  it('F1190: truncatePatch preserves UTF-16 surrogate pairs and handles negative maxBytes', () => {
    const cut = truncatePatch('a😀b', 4);
    expect(cut.truncated).toBe(true);
    expect(cut.patch.charCodeAt(1)).not.toBe(0xd83d);
    const neg = truncatePatch('abc', -1);
    expect(neg.truncated).toBe(true);
  });

  it('F1194: verifyFindingsAgainstDisk falls back to default anchorWindow on NaN or negative values', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-f1194-test-'));
    try {
      writeFileSync(join(root, 'a.ts'), 'export function myAnchor() { return 1; }\n');
      const finding = {
        id: 'f1',
        severity: 'medium',
        title: 'Issue in `myAnchor`',
        description: 'Call `myAnchor` safely',
        location: { file: 'a.ts', line: 1 },
      };
      const nanRes = await verifyFindingsAgainstDisk([finding] as never, {
        cwd: root,
        anchorWindow: Number.NaN,
      });
      expect(nanRes[0]?.verification?.status).toBe('verified');
      const negRes = await verifyFindingsAgainstDisk([finding] as never, {
        cwd: root,
        anchorWindow: -2,
      });
      expect(negRes[0]?.verification?.status).toBe('verified');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
