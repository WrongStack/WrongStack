import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { VerificationProcessRunner } from '../src/verification/verification-process.js';

describe('VerificationProcessRunner Infinity timeout regression', () => {
  it('does not immediately kill a healthy process when timeoutMs is Infinity', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-inf-timeout-'));
    try {
      const runner = new VerificationProcessRunner(tmpDir);
      const res = await runner.runProcess(
        process.execPath,
        ['-e', 'setTimeout(() => process.exit(0), 100)'],
        { cwd: tmpDir, timeoutMs: Number.POSITIVE_INFINITY },
      );
      expect(res.exitCode).toBe(0);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
