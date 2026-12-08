import type { PermissionRequest as AcpPermissionRequest } from '@wrongstack/acp';
import type { Tool } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { wrongstackAcpPermissionPolicy } from '../src/acp-permission-bridge.js';

function makeReq(title: string): AcpPermissionRequest {
  return {
    signal: new AbortController().signal,
    toolCall: { toolCallId: 'tc', title, kind: 'other', rawInput: {} },
    options: [
      { optionId: 'allow', kind: 'allow_once', name: 'Allow' },
      { optionId: 'reject', kind: 'reject_once', name: 'Reject' },
    ],
  } as unknown as AcpPermissionRequest;
}

describe('wrongstackAcpPermissionPolicy MCP enforcement', () => {
  it('refuses MCP tools when allowMcp is false even if getTool returns a registered tool', async () => {
    const mcpTool = {
      name: 'mcp__wrongstack-kanban__kanban_manage',
      capabilities: [],
    } as unknown as Tool;
    const policy = wrongstackAcpPermissionPolicy({
      evaluate: async () => ({ permission: 'auto', source: 'default' }),
      getTool: (name) => (name === mcpTool.name ? mcpTool : undefined),
      projectRoot: '/repo',
      allowMcp: false,
    });

    const res = await policy(makeReq('mcp__wrongstack-kanban__kanban_manage'));
    expect(res).toEqual({ outcome: 'selected', optionId: 'reject' });
  });

  it('prefers the longest matching server prefix for <server>-<tool> titles', async () => {
    const evaluated: string[] = [];
    const policy = wrongstackAcpPermissionPolicy({
      evaluate: async (tool) => {
        evaluated.push(tool.name);
        return tool.name.startsWith('mcp__github-enterprise__')
          ? { permission: 'deny', source: 'user', reason: 'blocked' }
          : { permission: 'auto', source: 'default' };
      },
      getTool: () => undefined,
      projectRoot: '/repo',
      registeredMcpServers: ['github', 'github-enterprise'],
    });

    const res = await policy(makeReq('github-enterprise-create_issue'));
    expect(evaluated).toEqual(['mcp__github-enterprise__create_issue']);
    expect(res).toEqual({ outcome: 'selected', optionId: 'reject' });
  });
});
