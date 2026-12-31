import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyGoalProject } from '../src/project-verifier.js';

describe('verifyGoalProject abort handling (F746)', () => {
  it('returns ok: false when signal is already aborted', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'goal-f746-'));
    try {
      await fsp.mkdir(path.join(tmp, 'node_modules'), { recursive: true });
      await fsp.writeFile(
        path.join(tmp, 'package.json'),
        JSON.stringify({ name: 'fixture', scripts: { typecheck: 'node -e "process.exit(1)"' } }),
      );
      const ac = new AbortController();
      ac.abort();
      const res = await verifyGoalProject({ cwd: tmp, steps: ['typecheck'], signal: ac.signal });
      expect(res.ok).toBe(false);
      expect(res.output).toContain('aborted');
    } finally {
      await fsp.rm(tmp, { recursive: true, force: true });
    }
  });
});
