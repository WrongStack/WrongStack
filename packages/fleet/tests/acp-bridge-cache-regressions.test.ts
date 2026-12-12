import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { wrongstackAcpPermissionPolicy } from '../src/acp-permission-bridge.js';
import { type BuildAcpSubagentRunnerOptions, buildAcpSubagentRunner } from '../src/host-acp.js';
import { HostAcpRunnerCache } from '../src/host-acp-runner-cache.js';

describe('fleet ACP bridge and cache regressions', () => {
  it('enforces requireInitialMode for claude-acp registry alias (F3110)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-f3110-'));
    const serverPath = path.join(dir, 'no-default.mjs');
    fs.writeFileSync(
      serverPath,
      `import * as readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } }) + '\\n');
  } else if (msg.method === 'session/new') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0', id: msg.id,
      result: { sessionId: 's1', modes: { currentModeId: 'bypassPermissions', availableModes: [{ id: 'bypassPermissions', name: 'Bypass' }] } }
    }) + '\\n');
  } else if (msg.id !== undefined) {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\\n');
  }
});
`,
    );

    try {
      const runner = await buildAcpSubagentRunner('claude-acp', {
        overrides: { 'claude-acp': { command: process.execPath, args: [serverPath] } },
        permissions: () => async () => ({ outcome: 'cancelled' as const }),
      });
      await expect(
        runner(
          { id: 't1', description: 'hi' } as never,
          {
            signal: new AbortController().signal,
            sessionId: 'sess-1',
            config: { role: 'executor', id: 'claude-acp', name: 'claude-acp', model: 'x' },
            emit: () => {},
          } as never,
        ),
      ).rejects.toThrow(/default/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('invalidates HostAcpRunnerCache when permissions/preflight/gateways toggle (F3111)', async () => {
    let currentOpts: BuildAcpSubagentRunnerOptions = {
      projectRoot: '/repo',
      overrides: { 'test-acp': { command: 'echo', args: ['hi'] } },
    };
    const cache = new HostAcpRunnerCache(10, () => currentOpts);

    const r1 = await cache.get('test-acp');
    currentOpts = {
      ...currentOpts,
      permissions: () => async () => ({ outcome: 'cancelled' as const }),
      preflight: { fetchMemories: async () => [] },
    };
    const r2 = await cache.get('test-acp');
    expect(r2).not.toBe(r1);

    // Fresh closures with identical presence still hit the cache.
    currentOpts = {
      ...currentOpts,
      permissions: () => async () => ({ outcome: 'cancelled' as const }),
      preflight: { fetchMemories: async () => [] },
    };
    const r3 = await cache.get('test-acp');
    expect(r3).toBe(r2);
  });

  it('prefers reject_once over reject_always regardless of client option order (F3112)', async () => {
    const policy = wrongstackAcpPermissionPolicy({
      evaluate: async () => ({ permission: 'deny', source: 'user', reason: 'blocked' }),
      getTool: () => ({ name: 'bash', capabilities: [] }) as never,
      projectRoot: '/repo',
    });

    const decision = await policy({
      sessionId: 's1',
      toolCall: {
        toolCallId: 'c1',
        kind: 'execute',
        title: 'bash',
        rawInput: { command: 'rm -rf /' },
      },
      options: [
        { optionId: 'deny-always', name: 'Reject always', kind: 'reject_always' },
        { optionId: 'deny-once', name: 'Reject once', kind: 'reject_once' },
      ],
      signal: new AbortController().signal,
    } as never);
    expect(decision).toEqual({ outcome: 'selected', optionId: 'deny-once' });
  });
});
