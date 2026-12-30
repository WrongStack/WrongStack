import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DefaultPermissionPolicy } from '../../src/security/permission-policy.js';
import { ReadOnlyPermissionPolicy } from '../../src/security/readonly-permission-policy.js';
import { generateTotpSecret, verifyTotpCounter } from '../../src/security/totp.js';
import { tokenizeShell } from '../../src/security/yolo-shell-scan.js';

describe('core security audit regressions (F115, F117, F118, F119)', () => {
  it('ignores non-finite ttlMs instead of persisting allowUntil: null (F115)', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-f115-vitest-'));
    try {
      const trustFile = path.join(tmpDir, 'trust.json');
      const policy = new DefaultPermissionPolicy({ trustFile });
      await policy.trust({ tool: 'bash', pattern: 'ls', ttlMs: Number.NaN });
      const raw = JSON.parse(await fs.readFile(trustFile, 'utf8'));
      expect('allowUntil' in raw.bash).toBe(false);
      await policy.reload();
      expect(policy.getPolicyDiagnostics()).toEqual([]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('returns undefined instead of throwing on extreme TOTP stepSeconds (F117)', () => {
    const secret = generateTotpSecret();
    expect(verifyTotpCounter('123456', secret, Date.now(), 1, 1e-308)).toBeUndefined();
  });

  it('does not misread pwsh -ConfigurationName as -c command flag (F118)', () => {
    const tokens = tokenizeShell('pwsh -ConfigurationName foo -Command "rm -rf /"');
    expect(tokens).toContain('rm');
    expect(tokens).toContain('-rf');
    expect(tokens).toContain('/');
  });

  it('resolves relative report paths against ctx.workingDir in ReadOnlyPermissionPolicy (F119)', async () => {
    const root = path.join(os.tmpdir(), 'ws-f119-vitest-repo');
    const subDir = path.join(root, 'src');
    const inner: any = { evaluate: async () => 'auto' };
    const policy = new ReadOnlyPermissionPolicy(inner, root);
    const bad = await policy.evaluate(
      { name: 'write', capabilities: ['fs.write'], mutating: true } as any,
      { path: '.temp_files/escape.md' },
      { cwd: root, workingDir: subDir, projectRoot: root, meta: { readOnly: true } } as any,
    );
    expect(bad).not.toBe('auto');
  });
});
