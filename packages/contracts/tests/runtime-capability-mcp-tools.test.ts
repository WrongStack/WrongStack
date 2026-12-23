import { describe, expect, it } from 'vitest';
import {
  missingRequiredRuntimeTools,
  registeredMcpToolNames,
} from '../src/types/runtime-capability-manifest.js';

const registered = [
  'read',
  'plugin_tool',
  'mcp__agora-mesh__inbox',
  'mcp__mail__inbox',
  'mcp__mesh__team_status',
  'mcp__remote__exec',
];

describe('tools a skill needs that are not built in', () => {
  it('accepts a registered plugin tool and an MCP tool by full or short name', () => {
    expect(
      missingRequiredRuntimeTools(
        ['read', 'plugin_tool', 'mcp__mesh__team_status', 'team_status', 'inbox'],
        registered,
      ),
    ).toEqual([]);
  });

  it('still reports a tool nobody registered', () => {
    expect(
      missingRequiredRuntimeTools(['ghost_tool', 'status', 'mcp__mesh__inbox'], registered),
    ).toEqual(['ghost_tool', 'status', 'mcp__mesh__inbox']);
  });

  it('never lets an MCP server stand in for a built-in tool', () => {
    expect(missingRequiredRuntimeTools(['exec'], registered)).toEqual(['exec']);
    expect(missingRequiredRuntimeTools(['exec'], [...registered, 'exec'])).toEqual([]);
  });

  it('lists every server that has the tool instead of choosing one', () => {
    expect(registeredMcpToolNames('inbox', registered)).toEqual([
      'mcp__agora-mesh__inbox',
      'mcp__mail__inbox',
    ]);
    expect(registeredMcpToolNames('box', registered)).toEqual([]);
  });
});
