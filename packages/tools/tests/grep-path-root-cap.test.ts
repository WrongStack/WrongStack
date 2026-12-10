import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { __resetRgDetectionForTests, __setRgAvailableForTests, grepTool } from '../src/grep.js';
import { mkSandbox, newSignal } from './fixtures.js';

describe('grep path expansion reports a capped root scope', () => {
  it('sets truncated when the wildcard root budget cuts the scope', async () => {
    const sb = await mkSandbox();
    __resetRgDetectionForTests();
    __setRgAvailableForTests(false);
    try {
      // MAX_SEARCH_ROOTS is 64: more packages than that cannot all be searched.
      const total = 70;
      for (let i = 0; i < total; i++) {
        const dir = path.join(sb.dir, 'packages', `pkg${String(i).padStart(2, '0')}`);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, 'x.ts'), 'needle\n');
      }
      const out = await grepTool.execute(
        { pattern: 'needle', path: 'packages/*', output_mode: 'files_with_matches', limit: 1000 },
        sb.ctx,
        { signal: newSignal() },
      );
      // The cap is still a cap, but it is no longer silent.
      expect(out.matches.length).toBe(64);
      expect(out.truncated).toBe(true);
    } finally {
      __resetRgDetectionForTests();
      await sb.cleanup();
    }
  });

  it('control: a scope under the cap is not reported as truncated', async () => {
    const sb = await mkSandbox();
    __resetRgDetectionForTests();
    __setRgAvailableForTests(false);
    try {
      for (const pkg of ['a', 'b', 'c']) {
        const dir = path.join(sb.dir, 'packages', pkg);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, 'x.ts'), 'needle\n');
      }
      const out = await grepTool.execute(
        { pattern: 'needle', path: 'packages/*', output_mode: 'files_with_matches' },
        sb.ctx,
        { signal: newSignal() },
      );
      expect(out.matches.length).toBe(3);
      expect(out.truncated).toBe(false);
    } finally {
      __resetRgDetectionForTests();
      await sb.cleanup();
    }
  });
});
