import type { MCPServerConfig } from '@wrongstack/contracts/types/config';
import { describe, expect, it } from 'vitest';
import { mcpPinState, searchMcpPresets } from '../src/preset-search.js';

const stdio = (command: string, args: string[], description = ''): MCPServerConfig =>
  ({ name: 'x', description, transport: 'stdio', command, args }) as MCPServerConfig;

describe('mcpPinState', () => {
  it.each([
    ['npx', ['-y', '@playwright/mcp@0.0.81'], 'pinned', '@playwright/mcp@0.0.81'],
    ['npx', ['-y', 'pkg@1.2.3'], 'pinned', 'pkg@1.2.3'],
    ['npx.cmd', ['-y', 'pkg@1.2.3-beta.1'], 'pinned', 'pkg@1.2.3-beta.1'],
    [
      'npx',
      ['-y', '@modelcontextprotocol/server-filesystem', '.'],
      'unpinned',
      '@modelcontextprotocol/server-filesystem',
    ],
    ['npx', ['-y', 'pkg@latest'], 'unpinned', 'pkg@latest'],
    ['npx', ['-y', 'pkg@^1.2.3'], 'unpinned', 'pkg@^1.2.3'],
    ['npx', ['-y', 'pkg@1'], 'unpinned', 'pkg@1'],
    ['bunx', ['pkg@2.0.0'], 'pinned', 'pkg@2.0.0'],
  ])('%s %j -> %s', (command, args, pin, packageSpec) => {
    expect(mcpPinState(stdio(command, args))).toEqual({ pin, packageSpec });
  });

  it.each([
    [['mcp-server-git', '--repository', '.'], 'unpinned', 'mcp-server-git'],
    [['mcp-server-git==0.6.2'], 'pinned', 'mcp-server-git==0.6.2'],
    [['pkg@1.2.3'], 'pinned', 'pkg@1.2.3'],
    [['--from', 'pkg==2.0.1', 'tool'], 'pinned', 'pkg==2.0.1'],
    [['--from', 'pkg>=2', 'tool'], 'unpinned', 'pkg>=2'],
    [['pkg==1.*'], 'unpinned', 'pkg==1.*'],
  ])('uvx %j -> %s', (args, pin, packageSpec) => {
    expect(mcpPinState(stdio('uvx', args))).toEqual({ pin, packageSpec });
  });

  it('treats a runner with no package argument as unpinned', () => {
    expect(mcpPinState(stdio('npx', ['-y']))).toEqual({ pin: 'unpinned' });
  });

  it('treats a non-runner command as local', () => {
    expect(mcpPinState(stdio('wstack', ['mcp', 'serve', 'kanban']))).toEqual({ pin: 'local' });
    expect(mcpPinState(stdio('C:\\tools\\server.exe', []))).toEqual({ pin: 'local' });
  });

  it('treats http transports as remote', () => {
    const cfg = { name: 'x', transport: 'streamable-http', url: 'https://e.example/mcp' };
    expect(mcpPinState(cfg as MCPServerConfig)).toEqual({ pin: 'remote' });
  });

  it('does not throw on a stdio entry with no command or args', () => {
    expect(mcpPinState({ name: 'x', transport: 'stdio' } as MCPServerConfig)).toEqual({
      pin: 'local',
    });
  });
});

describe('searchMcpPresets', () => {
  const servers: Record<string, MCPServerConfig> = {
    github: stdio('npx', ['-y', '@modelcontextprotocol/server-github'], 'GitHub API for issues'),
    gitlab: stdio('npx', ['-y', 'gitlab-mcp@1.0.0'], 'GitLab API'),
    memory: stdio('npx', ['-y', 'mem@2.0.0'], 'Remembers things about git history'),
    sqlite: stdio('npx', ['-y', 'sqlite-mcp'], 'Query a SQLite database'),
  };

  it('lists everything for an empty query, sorted by name', () => {
    expect(searchMcpPresets(servers, '').map((h) => h.name)).toEqual([
      'github',
      'gitlab',
      'memory',
      'sqlite',
    ]);
  });

  it('matches case-insensitively and ranks name matches before description matches', () => {
    expect(searchMcpPresets(servers, 'GIT').map((h) => h.name)).toEqual([
      'github',
      'gitlab',
      'memory',
    ]);
  });

  it('requires every term to match', () => {
    expect(searchMcpPresets(servers, 'api issues').map((h) => h.name)).toEqual(['github']);
    expect(searchMcpPresets(servers, 'api nothing')).toEqual([]);
  });

  it('reports pin state and package spec per hit', () => {
    const [gitlab] = searchMcpPresets(servers, 'gitlab');
    expect(gitlab).toMatchObject({
      name: 'gitlab',
      pin: 'pinned',
      packageSpec: 'gitlab-mcp@1.0.0',
    });
  });

  it('does not mutate its input', () => {
    const before = JSON.stringify(servers);
    searchMcpPresets(servers, 'git');
    expect(JSON.stringify(servers)).toBe(before);
  });
});
