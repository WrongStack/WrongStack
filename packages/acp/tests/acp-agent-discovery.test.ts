import { EventEmitter } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawnInvocation } from '../src/agent/client-transport.js';
import {
  AGENTS_CATALOG,
  createAcpCommandProbe,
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
  it.each(AGENTS_CATALOG)('prefers Windows launchers over npm shell scripts for $id', ({ acp }) => {
    const home = makeTempHome();
    const bin = join(home, 'npm');
    mkdirSync(bin);
    const env = { APPDATA: home, PATH: '', PATHEXT: '.exe;.cmd' };
    const base = join(bin, acp.command);
    const args = [...(acp.args ?? [])];
    writeFileSync(`${base}.cmd`, '@echo off');
    writeFileSync(base, '#!/bin/sh');
    expect(resolveAcpCommandPath(acp.command, env, 'win32')).toBe(`${base}.cmd`);
    expect(spawnInvocation(acp.command, args, 'win32', env).args.at(-1)).toContain(`${base}.cmd`);
    writeFileSync(`${base}.exe`, '');
    expect(spawnInvocation(acp.command, args, 'win32', env)).toEqual({
      command: `${base}.exe`,
      args,
    });
  });

  it('does not let an earlier shell script hide a later Windows executable', () => {
    const first = makeTempHome();
    const second = makeTempHome();
    const env = { PATH: `${first};${second}`, PATHEXT: '.cmd;.exe' };
    writeFileSync(join(first, 'tool'), '#!/bin/sh');
    const exe = join(second, 'tool.exe');
    writeFileSync(exe, '');
    writeFileSync(`${exe}.cmd`, '');
    expect(resolveAcpCommandPath('tool.exe', env, 'win32')).toBe(exe);
    expect(resolveAcpCommandPath('tool', env, 'win32')).toBe(exe);
  });

  it('uses a fresh Windows inventory per scan and verifies candidates are files', () => {
    const home = makeTempHome();
    const bin = join(home, 'bin');
    mkdirSync(join(bin, 'directory.exe'), { recursive: true });
    writeFileSync(join(bin, 'tool.cmd'), 'bin');
    const env = { PATH: '"' + bin + '"', PATHEXT: '.exe;.cmd' };
    const probe = createAcpCommandProbe(env, 'win32');
    expect(probe('tool')).toBe(true);
    expect(probe('directory')).toBe(false);
    expect(probe('missing')).toBe(false);
    expect(probe('./tool')).toBe(false);
    writeFileSync(join(bin, 'missing.exe'), 'bin');
    expect(createAcpCommandProbe(env, 'win32')('missing')).toBe(true);
  });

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

    // Lower-case extensions match the files above on case-sensitive (Linux CI) filesystems too.
    const env = { PATH: '', USERPROFILE: home, PATHEXT: '.exe;.cmd;.bat' };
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

  it('executes an installer resolved outside PATH in userBinDirs', async () => {
    const home = makeTempHome();
    const isWin = process.platform === 'win32';
    let binDir: string;
    let baseEnv: NodeJS.ProcessEnv;

    if (isWin) {
      const appData = join(home, 'AppData', 'Roaming');
      binDir = join(appData, 'npm');
      mkdirSync(binDir, { recursive: true });
      writeFileSync(join(binDir, 'npm.cmd'), '@echo off\r\necho INSTALLED_OK\r\nexit /b 0\r\n');
      const systemRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
      baseEnv = {
        PATHEXT: '.COM;.EXE;.BAT;.CMD',
        SystemRoot: systemRoot,
        COMSPEC: process.env['COMSPEC'] ?? join(systemRoot, 'System32', 'cmd.exe'),
        USERPROFILE: home,
        APPDATA: appData,
      };
    } else {
      binDir = join(home, '.npm-global', 'bin');
      mkdirSync(binDir, { recursive: true });
      const npmBin = join(binDir, 'npm');
      writeFileSync(npmBin, '#!/bin/sh\necho INSTALLED_OK\nexit 0\n');
      chmodSync(npmBin, 0o755);
      baseEnv = { HOME: home };
    }

    const control = await installAcpAgent('claude-code', {
      env: { ...baseEnv, PATH: binDir },
      home,
      platform: process.platform,
      live: null,
    });
    expect(control.ok).toBe(true);
    expect(control.output).toContain('INSTALLED_OK');

    const offPath = await installAcpAgent('claude-code', {
      env: { ...baseEnv, PATH: '' },
      home,
      platform: process.platform,
      live: null,
    });
    expect(offPath.ok).toBe(true);
    expect(offPath.output).toContain('INSTALLED_OK');
  });

  it('uses resolvedInstaller directly for .exe on Windows and via cmd shim for .cmd', async () => {
    const createChild = () => {
      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter & { setEncoding: (enc: string) => void };
        stderr: EventEmitter & { setEncoding: (enc: string) => void };
        exitCode: number | null;
        signalCode: string | null;
      };
      child.stdout = Object.assign(new EventEmitter(), { setEncoding: vi.fn() });
      child.stderr = Object.assign(new EventEmitter(), { setEncoding: vi.fn() });
      child.exitCode = null;
      child.signalCode = null;
      queueMicrotask(() => {
        child.exitCode = 0;
        child.emit('close', 0);
      });
      return child;
    };

    const spawnCmd = vi.fn(() => createChild());
    const cmdPath = 'C:\\Users\\test\\AppData\\Roaming\\npm\\npm.cmd';
    const cmdResult = await installAcpAgent('claude-code', {
      platform: 'win32',
      env: {},
      live: null,
      resolveCommandPath: (cmd) => (cmd === 'npm' ? cmdPath : null),
      spawnProcess: spawnCmd as never,
    });
    expect(cmdResult.ok).toBe(true);
    expect(spawnCmd).toHaveBeenCalledWith(
      expect.stringMatching(/cmd\.exe$/i),
      ['/d', '/c', `call "${cmdPath}" "install" "-g" "@anthropic-ai/claude-code"`],
      expect.objectContaining({ windowsVerbatimArguments: true }),
    );

    const spawnExe = vi.fn(() => createChild());
    const exePath = 'C:\\Users\\test\\.local\\bin\\uv.exe';
    const exeResult = await installAcpAgent('mistral-vibe', {
      platform: 'win32',
      env: {},
      live: null,
      resolveCommandPath: (cmd) => (cmd === 'uv' ? exePath : null),
      spawnProcess: spawnExe as never,
    });
    expect(exeResult.ok).toBe(true);
    expect(spawnExe).toHaveBeenCalledWith(
      exePath,
      ['tool', 'install', 'mistral-vibe'],
      expect.not.objectContaining({ windowsVerbatimArguments: true }),
    );
  });
});
