import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HookRegistry } from '../src/hooks/registry.js';
import { HookRunner } from '../src/hooks/runner.js';
import { createPolicySandboxApprover } from '../src/sandbox/approver.js';
import { DefaultPermissionPolicy } from '../src/security/permission-policy.js';
import { reapplySnapshots } from '../src/storage/session-rewinder.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('core sandbox approver, session rewinder reapply, and background hook regressions', () => {
  it('F63: createPolicySandboxApprover grants on real DefaultPermissionPolicy auto verdict', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-core-f63-'));
    const trustFile = join(dir, 'trust.json');
    const ctx = { workingDir: dir, projectRoot: dir, sessionId: 's1' } as never;

    try {
      const allowPolicy = new DefaultPermissionPolicy({
        trustFile,
        promptDelegate: async () => 'yes',
      });
      const resAllow = await createPolicySandboxApprover(allowPolicy)(
        { tool: 'exec' } as never,
        { outcome: 'deny', reason: 'sandbox denied', missing: [] } as never,
        ctx,
      );
      expect(resAllow).toEqual({ granted: true, decidedBy: 'policy:auto' });

      const denyPolicy = new DefaultPermissionPolicy({
        trustFile,
        promptDelegate: async () => 'no',
      });
      const resDeny = await createPolicySandboxApprover(denyPolicy)(
        { tool: 'exec' } as never,
        { outcome: 'deny', reason: 'sandbox denied', missing: [] } as never,
        ctx,
      );
      expect(resDeny.granted).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F64: reapplySnapshots resolves relative paths against projectRoot and blocks symlink escapes', async () => {
    const base = mkdtempSync(join(tmpdir(), 'ws-core-f64-'));
    const projectRoot = join(base, 'project');
    const outsideDir = join(base, 'outside');
    mkdirSync(projectRoot, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });

    try {
      writeFileSync(join(projectRoot, 'rel.txt'), 'before', 'utf8');
      writeFileSync(join(outsideDir, 'secret.txt'), 'before', 'utf8');
      symlinkSync(
        outsideDir,
        join(projectRoot, 'link'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );

      const relRes = await reapplySnapshots(
        [{ files: [{ path: 'rel.txt', action: 'modified', before: 'before', after: 'after' }] }],
        projectRoot,
      );
      expect(relRes.conflicts).toEqual([]);
      expect(readFileSync(join(projectRoot, 'rel.txt'), 'utf8')).toBe('after');

      const symRes = await reapplySnapshots(
        [
          {
            files: [
              {
                path: join(projectRoot, 'link', 'secret.txt'),
                action: 'modified',
                before: 'before',
                after: 'pwned',
              },
            ],
          },
        ],
        projectRoot,
      );
      expect(symRes.conflicts.length).toBeGreaterThan(0);
      expect(readFileSync(join(outsideDir, 'secret.txt'), 'utf8')).toBe('before');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('F65: HookRunner.scheduleBackground does not drop pending payloads across loop-exit microtasks', async () => {
    const env = { cwd: process.cwd(), projectRoot: process.cwd(), sessionId: 'sess-f65' } as never;
    const toolRes = { output: 'ok', isError: false } as never;

    for (let offset = 0; offset <= 8; offset++) {
      const reg = new HookRegistry();
      const seen: number[] = [];
      const gate = deferred<void>();
      reg.registerInProcess(
        'PostToolUse',
        'write',
        async (input) => {
          const seq = (input.toolInput as { seq?: number } | undefined)?.seq;
          if (typeof seq === 'number') seen.push(seq);
          if (seq === 1) await gate.promise;
        },
        'test',
        { background: true },
      );
      const runner = new HookRunner({ registry: reg });
      await runner.postToolUse('write', { seq: 1 }, toolRes, env);
      gate.resolve();
      let p = Promise.resolve();
      for (let k = 0; k < offset; k++) p = p.then(() => {});
      void p.then(() => runner.postToolUse('write', { seq: 2 }, toolRes, env));
      for (let i = 0; i < 30; i++) await Promise.resolve();
      expect(seen).toContain(1);
      expect(seen).toContain(2);
    }
  });
});
