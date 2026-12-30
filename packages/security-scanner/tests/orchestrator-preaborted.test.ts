import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Provider } from '@wrongstack/contracts/types';
import { describe, expect, it, vi } from 'vitest';
import { SecurityScannerOrchestrator } from '../src/orchestrator.js';

describe('SecurityScannerOrchestrator pre-aborted signal regression', () => {
  it('aborts immediately without calling provider or writing reports when signal is pre-aborted', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'scanner-preabort-'));
    try {
      await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'demo' }));
      await fs.writeFile(path.join(tmpDir, 'index.js'), 'console.log("hi");\n');
      const complete = vi.fn();
      const ac = new AbortController();
      ac.abort(new Error('pre-cancelled'));

      const orch = new SecurityScannerOrchestrator();
      await expect(
        orch.run({ id: 'stub', complete } as unknown as Provider, {
          projectRoot: tmpDir,
          model: 'm',
          signal: ac.signal,
        }),
      ).rejects.toThrow();

      expect(complete).not.toHaveBeenCalled();
      const reportsExist = await fs.access(path.join(tmpDir, 'security-reports')).then(
        () => true,
        () => false,
      );
      expect(reportsExist).toBe(false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
