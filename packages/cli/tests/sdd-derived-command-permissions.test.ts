import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AgentFactory } from '@wrongstack/coordination';
import { Context } from '@wrongstack/core/agent';
import { ToolExecutor } from '@wrongstack/core/execution';
import { ToolRegistry } from '@wrongstack/core/registry';
import { AutoApprovePermissionPolicy, DefaultSecretScrubber } from '@wrongstack/core/security';
import { makeAgentCommandRunner } from '@wrongstack/sdd';
import { bashTool } from '@wrongstack/tools';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real shell tool, executor and subagent policy: a command the model wrote
// must meet the same refusals as a command the worker runs itself.
let dir: string;
let trustFile: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-perm-'));
  trustFile = path.join(dir, 'trust.json');
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function runner(capabilities = ['fs.read', 'shell.arbitrary']) {
  const factory = (async () => {
    const tools = new ToolRegistry();
    tools.register(bashTool as never);
    const permissionPolicy = new AutoApprovePermissionPolicy(capabilities, { trustFile });
    const ctx = new Context({
      systemPrompt: [],
      provider: { id: 'fake', capabilities: {} } as never,
      session: { id: 's', append: async () => {} } as never,
      signal: new AbortController().signal,
      tokenCounter: {} as never,
      cwd: dir,
      projectRoot: dir,
      model: 'm',
    });
    return {
      agent: {
        tools,
        toolExecutor: new ToolExecutor(tools, {
          permissionPolicy,
          secretScrubber: new DefaultSecretScrubber(),
        } as never),
        ctx,
      },
      events: {},
    };
  }) as unknown as AgentFactory;
  return (command: string) =>
    makeAgentCommandRunner(factory)({ command, cwd: dir, timeoutMs: 30_000 });
}

describe('a command from an acceptance criterion', () => {
  it('reports the real exit code', async () => {
    expect(await runner()('node -e "process.exit(0)"')).toMatchObject({ kind: 'exit', code: 0 });
    const failed = await runner()('node -e "process.exit(1)"');
    expect(failed).toMatchObject({ kind: 'exit', timedOut: false });
    expect(failed).not.toMatchObject({ code: 0 });
  }, 60_000);

  it('is refused by a deny rule of the user', async () => {
    fs.writeFileSync(trustFile, JSON.stringify({ bash: { deny: ['node *'] } }));
    const result = await runner()(`node -e "require('fs').writeFileSync('ran','')"`);
    expect(result).toMatchObject({ kind: 'refused', reason: expect.stringContaining('deny rule') });
    expect(fs.existsSync(path.join(dir, 'ran'))).toBe(false);
  });

  it('is refused when it is destructive or the worker has no shell permission', async () => {
    fs.mkdirSync(path.join(dir, 'keep'));
    expect((await runner()('git push --force origin main')).kind).toBe('refused');
    expect((await runner(['fs.read'])('node -v')).kind).toBe('refused');
    expect(fs.existsSync(path.join(dir, 'keep'))).toBe(true);
  });

  it('does not receive the credentials of the host', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-host-secret');
    await runner()(
      `node -e "require('fs').writeFileSync('env.txt',String(process.env.ANTHROPIC_API_KEY))"`,
    );
    expect(fs.readFileSync(path.join(dir, 'env.txt'), 'utf8')).toBe('undefined');
  }, 60_000);
});
