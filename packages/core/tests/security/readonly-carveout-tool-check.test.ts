import { describe, expect, it } from 'vitest';
import { ToolCapabilities } from '../../src/security/capabilities.js';
import { ReadOnlyPermissionPolicy } from '../../src/security/readonly-permission-policy.js';

describe('ReadOnlyPermissionPolicy report carve-out tool restriction (F3140)', () => {
  const allowInner = {
    evaluate: async () => ({ permission: 'auto' as const, source: 'trust' as const }),
    trust: async () => {},
    deny: async () => {},
    denyOnce: () => {},
    allowOnce: () => {},
    reload: async () => {},
  };
  const root = process.cwd();
  const policy = new ReadOnlyPermissionPolicy(allowInner, root);
  const ctx = { meta: { readOnly: true }, projectRoot: root, workingDir: root, cwd: root } as never;

  const makeTool = (name: string, capabilities: string[]) =>
    ({
      name,
      description: name,
      inputSchema: { type: 'object' },
      permission: 'auto' as const,
      mutating: true,
      capabilities,
      execute: async () => 'ok',
    }) as never;

  it('denies shell and delete tools even when input.path targets .temp_files/*.md', async () => {
    const bash = makeTool('bash', [ToolCapabilities.SHELL_ARBITRARY]);
    const del = makeTool('memory_delete', [ToolCapabilities.MEMORY_DELETE]);

    const bashRes = await policy.evaluate(
      bash,
      { command: 'rm -rf src', path: '.temp_files/report.md' },
      ctx,
    );
    const bashTrace = await policy.explain(
      bash,
      { command: 'rm -rf src', path: '.temp_files/report.md' },
      ctx,
    );
    const delRes = await policy.evaluate(del, { path: '.temp_files/report.md' }, ctx);

    expect(bashRes.permission).toBe('deny');
    expect(bashTrace.decision.permission).toBe('deny');
    expect(delRes.permission).toBe('deny');
  });

  it('still allows pure FS_WRITE tools to write .temp_files/*.md reports', async () => {
    const write = makeTool('write', [ToolCapabilities.FS_WRITE]);
    const res = await policy.evaluate(
      write,
      { path: '.temp_files/report.md', content: '# ok' },
      ctx,
    );
    expect(res.permission).toBe('auto');
  });
});
