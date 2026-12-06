import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectAcpAgentAuth,
  discoverAcpAgents,
  installAcpAgent,
  isSelfAcpAgentId,
  resolveAcpCommandPath,
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ws-acp-discovery-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('isSelfAcpAgentId', () => {
  it('identifies WrongStack self ids', () => {
    expect(isSelfAcpAgentId('wrongstack')).toBe(true);
    expect(isSelfAcpAgentId('wstack')).toBe(true);
    expect(isSelfAcpAgentId('wrongstack-acp')).toBe(true);
    expect(isSelfAcpAgentId('claude-code')).toBe(false);
  });
});

describe('resolveAcpCommandPath', () => {
  it('finds vendor binaries in user home install directories even when PATH is empty', () => {
    const home = makeTempHome();
    const kimiBin = join(home, '.kimi-code', 'bin');
    const droidBin = join(home, 'bin');
    const minimaxBin = join(home, '.minimax', 'bin');
    mkdirSync(kimiBin, { recursive: true });
    mkdirSync(droidBin, { recursive: true });
    mkdirSync(minimaxBin, { recursive: true });
    writeFileSync(join(kimiBin, 'kimi.exe'), 'bin');
    writeFileSync(join(droidBin, 'droid.exe'), 'bin');
    writeFileSync(join(minimaxBin, 'minimax.cmd'), '@echo off');

    const env = { PATH: '', USERPROFILE: home, PATHEXT: '.EXE;.CMD;.BAT' };
    expect(resolveAcpCommandPath('kimi', env, 'win32')?.toLowerCase()).toBe(
      join(kimiBin, 'kimi.exe').toLowerCase(),
    );
    expect(resolveAcpCommandPath('droid', env, 'win32')?.toLowerCase()).toBe(
      join(droidBin, 'droid.exe').toLowerCase(),
    );
    expect(resolveAcpCommandPath('minimax', env, 'win32')?.toLowerCase()).toBe(
      join(minimaxBin, 'minimax.cmd').toLowerCase(),
    );
  });
});

describe('detectAcpAgentAuth', () => {
  it('detects authenticated vs unauthenticated agents from local credential files and env vars', () => {
    const home = makeTempHome();
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(join(home, '.claude', '.credentials.json'), '{"oauth":{"ok":true}}');

    mkdirSync(join(home, '.codex'), { recursive: true });
    writeFileSync(join(home, '.codex', 'auth.json'), '{"tokens":{"access":"x"}}');

    const env: NodeJS.ProcessEnv = { OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '' };
    expect(detectAcpAgentAuth('claude-code', { home, env }).status).toBe('authenticated');
    expect(detectAcpAgentAuth('codex-cli', { home, env }).status).toBe('authenticated');
    expect(detectAcpAgentAuth('opencode', { home, env }).status).toBe('unauthenticated');
    expect(detectAcpAgentAuth('opencode', { home, env: { OPENCODE_API_KEY: 'test-key' } })).toEqual(
      { status: 'authenticated', source: 'OPENCODE_API_KEY' },
    );
  });
});

describe('discoverAcpAgents', () => {
  it('excludes uninstalled npx registry entries from installed set, excludes self, and sorts ready first', () => {
    const home = makeTempHome();
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(join(home, '.claude', '.credentials.json'), '{"ok":true}');

    const resolved = new Map<string, string>([
      ['npx', '/usr/bin/npx'],
      ['claude', '/usr/local/bin/claude'],
      ['opencode', '/usr/local/bin/opencode'],
    ]);

    const agents = discoverAcpAgents({
      home,
      env: {},
      resolveCommandPath: (cmd) => resolved.get(cmd) ?? null,
      live: {
        fetchedAt: '2026-12-06T00:00:00Z',
        byId: {
          'claude-acp': { command: 'npx', args: ['-y', '@agentclientprotocol/claude-agent-acp'] },
          'phantom-npx-agent': { command: 'npx', args: ['-y', 'phantom-acp@1.0.0'] },
          wrongstack: { command: 'wstack', args: ['acp'] },
        },
        agents: [
          {
            id: 'phantom-npx-agent',
            displayName: 'Phantom Agent',
            vendor: 'community',
            probe: { command: 'npx', args: ['--version'] },
            acp: { command: 'npx', args: ['-y', 'phantom-acp@1.0.0'] },
            supports: { loadSession: true, promptImages: true, terminal: true, fs: true },
            integration: 'native',
            docs: 'https://example.com',
          },
          {
            id: 'wrongstack',
            displayName: 'WrongStack',
            vendor: 'community',
            probe: { command: 'wstack', args: ['--version'] },
            acp: { command: 'wstack', args: ['acp'] },
            supports: { loadSession: true, promptImages: true, terminal: true, fs: true },
            integration: 'native',
            docs: '',
          },
        ],
      },
    });

    expect(agents.some((a) => a.id === 'wrongstack')).toBe(false);

    const installed = agents.filter((a) => a.installed);
    expect(installed.map((a) => a.id)).toEqual(['claude-code', 'opencode']);
    expect(installed[0]?.status).toBe('ready');
    expect(installed[1]?.status).toBe('needs-login');

    const phantom = agents.find((a) => a.id === 'phantom-npx-agent');
    expect(phantom?.installed).toBe(false);
    expect(phantom?.status).toBe('not-installed');
    expect(phantom?.install?.hint).toBe('npm install -g phantom-acp');
  });
});

describe('installAcpAgent', () => {
  it('refuses to install WrongStack itself', async () => {
    const result = await installAcpAgent('wrongstack');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('WrongStack');
  });
});
