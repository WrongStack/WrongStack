import { makeTrustBoundaryPermissionPolicy, type PermissionRequest } from '@wrongstack/acp';
import type { Tool } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { wrongstackAcpPermissionPolicy } from '../src/acp-permission-bridge.js';

async function effects(title: string, rawInput: Record<string, unknown>) {
  const request: PermissionRequest = {
    signal: new AbortController().signal,
    options: [{ optionId: 'no', name: 'Reject', kind: 'reject_once' }],
    toolCall: {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tc' as PermissionRequest['toolCall']['toolCallId'],
      kind: 'execute',
      title,
      rawInput,
    },
  };
  const seen: unknown[] = [];
  const fleet = wrongstackAcpPermissionPolicy({
    projectRoot: '/repo',
    getTool: (name) => ({ name }) as Tool,
    evaluate: async (tool, input) => {
      seen.push([tool.name, input]);
      return { permission: 'deny', source: 'default' };
    },
  });
  const trust = makeTrustBoundaryPermissionPolicy({
    boundary: {
      async evaluate({ capability, subject, risk }) {
        seen.push([capability, subject.kind, subject.id, risk]);
        return { kind: 'confirm', reason: 'needs consent', prompt: 'Allow?' };
      },
    },
  });
  for (const policy of [fleet, trust]) {
    expect(await policy(request)).toEqual({ outcome: 'selected', optionId: 'no' });
  }
  return seen;
}

describe('ACP execute policy parity', () => {
  it('resolves MCP identity before interpreting tool arguments as paths', async () => {
    const name = 'mcp__wrongstack-index__codebase_repo_map';
    const input = { path: '/repo' };
    for (const title of [name, 'codebase_repo_map', 'codebase_repo_map on wrongstack-index']) {
      expect(await effects(title, input)).toEqual([
        [name, input],
        ['mcp.tool.call', 'resource', name, 'high'],
      ]);
    }
  });

  it.each(['CommandLine', 'cmd', 'command'])('keeps %s verbatim', async (key) => {
    const command = '  node --test "tests/a b.js" && pwd\n';
    expect(await effects('Terminal', { [key]: command })).toEqual([
      ['bash', { command }],
      ['process.spawn', 'command', command, 'high'],
    ]);
  });

  it('never sends ambiguous or empty commands to an evaluator', async () => {
    expect(await effects('codebase_repo_map', { CommandLine: 'pwd' })).toEqual([]);
    expect(await effects('Terminal', { command: 'pwd', CommandLine: 'node' })).toEqual([]);
    expect(await effects('Terminal', { CommandLine: ' ' })).toEqual([]);
    expect(await effects('Terminal', {})).toEqual([]);
  });
});
