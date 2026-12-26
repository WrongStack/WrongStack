import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SqliteMemoryPort } from '@wrongstack/sage';
import { describe, expect, it } from 'vitest';
import { createAttachedSageMcp } from '../src/attached-server.js';
import { main, parseArgs } from '../src/cli.js';
import { proposalOnlyCandidatesTool, selectAllowedTools } from '../src/policy.js';

describe('sage-mcp proposal policy and CLI errors', () => {
  it('excludes destructive memory_candidates even when proposals is true', () => {
    const tool = {
      name: 'memory_candidates',
      permission: 'confirm',
      riskTier: 'destructive',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => ({}),
    };
    expect(selectAllowedTools([tool as never], { proposals: true })).toEqual([]);
  });

  it('rejects any scope outside PROPOSAL_SCOPES in proposalOnlyCandidatesTool.validate', () => {
    const wrapped = proposalOnlyCandidatesTool(
      {
        name: 'memory_candidates',
        permission: 'confirm',
        riskTier: 'standard',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string' },
            scope: { type: 'string' },
          },
        },
        validate: () => [],
        execute: async (input: unknown) => input,
      } as never,
      'codex',
    );
    expect(
      wrapped.validate?.({ action: 'propose', scope: 'session' } as never)?.length,
    ).toBeGreaterThan(0);
    expect(
      wrapped.validate?.({ action: 'propose', scope: 'global' } as never)?.length,
    ).toBeGreaterThan(0);
    expect(wrapped.validate?.({ action: 'propose', scope: 'project' } as never)).toEqual([]);
  });

  it('rejects forbidden actions/scopes when execute() is invoked directly', async () => {
    const wrapped = proposalOnlyCandidatesTool(
      {
        name: 'memory_candidates',
        permission: 'confirm',
        riskTier: 'standard',
        inputSchema: { type: 'object', properties: { action: { type: 'string' } } },
        execute: async (input: unknown) => ({ executed: input }),
      } as never,
      'codex',
    );
    await expect(
      wrapped.execute({ action: 'accept', candidate_id: 'c1' } as never, {} as never, {} as never),
    ).rejects.toThrow(/not available over MCP/);
  });

  it('swallows synchronous throws from releaseConnection in idle-release timer', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sage-mcp-release-'));
    const base = new SqliteMemoryPort({ projectRoot: dir });
    await base.initialize();
    let uncaught: Error | undefined;
    const onUncaught = (err: Error) => {
      uncaught = err;
    };
    process.once('uncaughtException', onUncaught);
    const port = Object.assign(base, {
      releaseConnection() {
        throw new Error('boom-release');
      },
    });
    try {
      const attached = createAttachedSageMcp(port as never, { projectRoot: dir, idleReleaseMs: 0 });
      await attached.host.callTool('memory_search', { query: 'test' });
      await new Promise((resolve) => setTimeout(resolve, 25));
      attached.dispose();
      expect(uncaught).toBeUndefined();
    } finally {
      process.off('uncaughtException', onUncaught);
      await base.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resets httpPort to 0 when a later --port value is invalid', () => {
    expect(parseArgs(['--port', '8080', '--port', '99999'], {}).httpPort).toBe(0);
  });

  it('returns exit code 2 for out-of-root --storage-dir instead of rejecting', async () => {
    const code = await main([
      '--project-root',
      process.cwd(),
      '--storage-dir',
      path.resolve(process.cwd(), '..'),
    ]);
    expect(code).toBe(2);
  });
});
