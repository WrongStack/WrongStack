import { type ChildProcess, type SpawnOptions, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
        '/s',
        '/c',
        String.raw`"start "WrongStack ACP Login - GitHub Copilot CLI" cmd.exe /s /k "C:\Users\test\AppData\Roaming\npm\copilot.cmd login""`,
      ],
      expect.objectContaining({
        detached: true,
        windowsHide: false,
        windowsVerbatimArguments: true,
      }),
    );
    expect(unref).toHaveBeenCalledOnce();
  });

  it.skipIf(process.platform !== 'win32')(
    'runs a login command whose path has a space',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'wstack login '));
      const bin = join(dir, 'codex.cmd');
      writeFileSync(bin, '@echo RAN %*\r\n');
      let output = '';
      let closed: Promise<unknown> = Promise.resolve();
      try {
        const result = launchAcpAgentLogin('codex-cli', {
          platform: 'win32',
          live: null,
          resolveCommandPath: () => bin,
          // The real command line, but in this console and ending by itself.
          spawnProcess: ((command: string, args: string[], options: SpawnOptions) => {
            const here = args.map((arg) =>
              arg.replace('start "', 'start /b /wait "').replace(' /k ', ' /c '),
            );
            const child = spawn(command, here, {
              ...options,
              detached: false,
              stdio: ['ignore', 'pipe', 'pipe'],
              windowsHide: true,
            });
            for (const stream of [child.stdout, child.stderr])
              stream?.on('data', (chunk) => {
                output += chunk;
              });
            closed = once(child, 'close');
            return child;
          }) as never,
        });
        expect(result.ok).toBe(true);
        await closed;
        expect(output.trim()).toBe('RAN login --device-auth');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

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
