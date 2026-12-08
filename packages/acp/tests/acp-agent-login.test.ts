import type { ChildProcess, spawn } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { launchAcpAgentLogin } from '../src/index.js';

describe('launchAcpAgentLogin', () => {
  it('refuses WrongStack self ids and uninstalled agents', () => {
    expect(launchAcpAgentLogin('wrongstack').ok).toBe(false);
    const missing = launchAcpAgentLogin('copilot', {
      resolveCommandPath: () => null,
      live: null,
    });
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('not installed');
  });

  it('spawns a detached Windows terminal with the resolved binary and documented login args', () => {
    const unref = vi.fn();
    const spawnProcess = vi.fn(() => ({ unref }) as unknown as ChildProcess);

    const result = launchAcpAgentLogin('copilot', {
      platform: 'win32',
      env: {},
      live: null,
      resolveCommandPath: (cmd) =>
        cmd === 'copilot'
          ? 'C:\\Users\\test\\AppData\\Roaming\\npm\\copilot.cmd'
          : cmd === 'npx'
            ? 'C:\\npm\\npx.cmd'
            : null,
      spawnProcess: spawnProcess as never,
    });

    expect(result.ok).toBe(true);
    expect(result.command).toBe('copilot login');
    expect(spawnProcess).toHaveBeenCalledWith(
      'cmd.exe',
      [
        '/c',
        'start',
        'WrongStack ACP Login - GitHub Copilot CLI',
        'cmd.exe',
        '/k',
        'C:\\Users\\test\\AppData\\Roaming\\npm\\copilot.cmd login',
      ],
      expect.objectContaining({ detached: true, windowsHide: false }),
    );
    expect(unref).toHaveBeenCalledOnce();
  });

  it('starts Codex device-code sign-in from the ACP registry alias', () => {
    const spawnProcess = vi.fn(() => ({ unref: vi.fn() }) as unknown as ChildProcess);

    const result = launchAcpAgentLogin('codex-acp', {
      platform: 'linux',
      env: {},
      live: null,
      resolveCommandPath: (command) =>
        ['codex', 'npx', 'x-terminal-emulator'].includes(command) ? `/usr/bin/${command}` : null,
      spawnProcess: spawnProcess as typeof spawn,
    });

    expect(result).toMatchObject({ ok: true, command: 'codex login --device-auth' });
    expect(spawnProcess).toHaveBeenCalledWith(
      'x-terminal-emulator',
      ['-e', '/usr/bin/codex', 'login', '--device-auth'],
      expect.objectContaining({ detached: true }),
    );
  });
});
