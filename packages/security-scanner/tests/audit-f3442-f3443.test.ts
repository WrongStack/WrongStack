import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractJsonBlock } from '../src/json-extractor.js';
import { readScanText } from '../src/scan-parts.js';

describe('Round 6 security-scanner audit regressions (F3442, F3443)', () => {
  it('avoids quadratic backtracking in extractJsonBlock while still extracting nested JSON (F3442)', () => {
    const nested = `${'{x'.repeat(1000)}${'}'.repeat(1000)}`;
    const t0 = performance.now();
    extractJsonBlock(nested, 'object');
    expect(performance.now() - t0).toBeLessThan(100);

    const unmatched = '{'.repeat(5000);
    const t1 = performance.now();
    extractJsonBlock(unmatched, 'object');
    expect(performance.now() - t1).toBeLessThan(100);

    expect(
      extractJsonBlock('Here is prose { ignored {"ok":true,"n":42} } trailing', 'object'),
    ).toBe('{"ok":true,"n":42}');
    expect(extractJsonBlock('prefix {} suffix', 'object')).toBe('{}');
  });

  it('finds JSON after a lone quote in the prose', () => {
    expect(extractJsonBlock('A 5" pipe. {"a":1}', 'object')).toBe('{"a":1}');
    expect(extractJsonBlock('5" [{"c":"]"}] end', 'array')).toBe('[{"c":"]"}]');
  });

  it('does not truncate UTF-16 surrogate pairs in readScanText (F3443)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3443-test-'));
    try {
      const splitFile = join(dir, 'split.txt');
      writeFileSync(splitFile, `${'a'.repeat(1999)}\u{1F600}${'b'.repeat(10)}`, 'utf8');
      const r1 = await readScanText(splitFile, 'quick');
      const line1 = r1.parts[0]!.replace(/^1\| /, '').replace(/\n$/, '');
      expect(r1.cutAt).toBe(1999);
      expect(line1).toHaveLength(1999);
      expect(line1.charCodeAt(line1.length - 1)).toBe(0x61);

      const exactFile = join(dir, 'exact.txt');
      writeFileSync(exactFile, `${'a'.repeat(1998)}\u{1F600}${'b'.repeat(10)}`, 'utf8');
      const r2 = await readScanText(exactFile, 'quick');
      expect(r2.cutAt).toBe(2000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
