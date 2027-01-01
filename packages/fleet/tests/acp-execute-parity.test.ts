import { makeTrustBoundaryPermissionPolicy, type PermissionRequest } from '@wrongstack/acp';
import type { Tool } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { wrongstackAcpPermissionPolicy } from '../src/acp-permission-bridge.js';

async function effects(title: string, rawInput: Record<string, unknown>, text?: string) {
  const request: PermissionRequest = {
    signal: new AbortController().signal,
    options: [{ optionId: 'no', name: 'Reject', kind: 'reject_once' }],
    toolCall: {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tc' as PermissionRequest['toolCall']['toolCallId'],
      kind: 'execute',
      title,
      rawInput,
      ...(text ? { content: [{ type: 'content', content: { type: 'text', text } }] } : {}),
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
  it.each(['Arguments', 'ServerName', 'ToolName'])(
    'preserves ordinary %s parameters',
    async (key) => {
      const name = 'mcp__example__inspect';
      const input = { [key]: 'value' };
      expect(await effects(name, input)).toEqual([
        [name, input],
        ['mcp.tool.call', 'resource', name, 'high'],
      ]);
    },
  );

  it('checks the structured tool and never treats mixed requests as commands', async () => {
    const name = 'mcp__wrongstack-index__codebase_repo_map';
    const title = 'MCP Tool codebase_repo_map';
    const input = { path: '/repo' };
    const raw = { ServerName: 'wrongstack-index', ToolName: 'codebase_repo_map', Arguments: input };
    expect(await effects(title, raw)).toEqual([
      [name, input],
      ['mcp.tool.call', 'resource', name, 'high'],
    ]);
    expect(await effects(title, raw, 'Running: pwd')).toEqual([]);
    expect(await effects(title, { CommandLine: 'pwd' })).toEqual([]);
    expect(await effects('Terminal', { ...raw, command: 'pwd' })).toEqual([]);
  });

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

  it('refuses an MCP name that travels with a shell command in any field', async () => {
    const name = 'mcp__wrongstack-index__codebase_repo_map';
    for (const input of [
      { script: 'pwd' },
      { argv: ['pwd'] },
      { args: ['-c', 'pwd'] },
      { args: '-c pwd' },
    ]) {
      expect(await effects(name, input)).toEqual([]);
    }
    expect(await effects(name, {}, 'Running: pwd')).toEqual([]);
    expect(await effects(name, {}, 'Reads the map of the project')).toHaveLength(2);
  });

  it('does not read a command line that starts like an MCP name as a tool', async () => {
    for (const title of [
      'mcp__a__b; pwd',
      'mcp__a b__c',
      'mcp__a__b\npwd',
      'mcp__a__$(pwd)',
      'wrongstack-index: repo map · pwd',
      'map (wrongstack-index MCP Server): pwd',
    ]) {
      expect(await effects(title, {})).toEqual([]);
    }
  });
});
