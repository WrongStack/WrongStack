/**
 * Tests for `boot/launch-menu.ts` — the interactive launch menu.
 *
 * Three concerns covered:
 *   1. shouldSkipMenu  — pure predicate, no I/O.
 *   2. runLaunchMenu   — readLine mock, summary gate, port/host prompts,
 *                        cancellation, and the default-port fallback.
 *   3. applyLaunchMenuToArgv — pure argv transformation.
 *   4. toPersistedMenuChoice / persistMenuChoice — persistence shape
 *      and port-range validation.
 *
 * The TTY predicate (`isStdinTTY()`) is satisfied by default because
 * vitest runs in a TTY-capable environment. Tests that need to
 * simulate a non-TTY environment pass `flags['no-menu']` or set
 * stdin.isTTY manually. We rely on the explicit skip predicates
 * (`--no-menu`, `--no-interactive`, known subcommand, etc.) instead
 * of mocking isStdinTTY directly — the predicate has its own
 * dedicated tests.
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  applyLaunchMenuToArgv,
  runLaunchMenu as launchMenu,
  shouldSkipMenu,
  toPersistedMenuChoice,
} from '../src/boot/launch-menu.js';
import { detectLaunchTailscale } from '../src/boot/launch-tailscale.js';
import type { ReadlineInputReader } from '../src/input-reader.js';
import type { TerminalRenderer } from '../src/renderer.js';

const runLaunchMenu = (deps: Parameters<typeof launchMenu>[0]) =>
  launchMenu({
    locateDesktop: () => ({ status: 'not-installed', searched: [] }),
    detectTailscale: async () => ({ state: 'unavailable', addresses: [] }),
    ...deps,
  });

describe('Tailscale launch discovery', () => {
  const interfaceAt = (
    address: string,
    family: 'IPv4' | 'IPv6' = 'IPv4',
  ): os.NetworkInterfaceInfo => {
    const base = { address, internal: false, netmask: '', mac: '', cidr: null };
    return family === 'IPv6' ? { ...base, family, scopeid: 0 } : { ...base, family };
  };

  it('uses the daemon status and only offers addresses present on the host', async () => {
    const status = async () =>
      JSON.stringify({
        BackendState: 'Running',
        TailscaleIPs: ['100.67.8.9', 'fd7a:115c:a1e0::321'],
      });
    expect(
      await detectLaunchTailscale(status, () => ({
        utun7: [interfaceAt('fd7a:115c:a1e0::321', 'IPv6')],
      })),
    ).toEqual({
      state: 'connected',
      addresses: ['100.67.8.9', 'fd7a:115c:a1e0::321'],
      bindAddress: 'fd7a:115c:a1e0::321',
    });
    expect(await detectLaunchTailscale(status, () => ({}))).not.toHaveProperty('bindAddress');
  });

  it('distinguishes a stopped daemon from a detected interface without daemon status', async () => {
    const interfaces = () => ({
      Tailscale: [interfaceAt('100.67.8.9')],
      eth0: [interfaceAt('100.70.1.1')],
    });
    const unavailable = async () => {
      throw Error('Status unavailable');
    };
    expect(await detectLaunchTailscale(unavailable, interfaces)).toEqual({
      state: 'unverified',
      addresses: ['100.67.8.9'],
      bindAddress: '100.67.8.9',
    });
    expect(
      await detectLaunchTailscale(async () => '{"BackendState":"Stopped"}', interfaces),
    ).toEqual({
      state: 'disconnected',
      addresses: [],
    });
    expect(
      await detectLaunchTailscale(unavailable, () => ({ eth0: [interfaceAt('100.70.1.1')] })),
    ).toEqual({
      state: 'unavailable',
      addresses: [],
    });
  });

  it('offers the local IPv6 address when the daemon and interface spell it differently', async () => {
    const daemonAddress = 'fd7a:115c:a1e0::321';
    const result = await detectLaunchTailscale(
      async () => JSON.stringify({ BackendState: 'Running', TailscaleIPs: [daemonAddress] }),
      () => ({ utun7: [interfaceAt('fd7a:115c:a1e0:0:0:0:0:0321', 'IPv6')] }),
    );
    expect(result.bindAddress).toBe(daemonAddress);
  });
});

// ── Renderer / reader mocks ─────────────────────────────────────────────

function makeRenderer(): TerminalRenderer {
  return {
    write: vi.fn(),
    writeLine: vi.fn(),
    writeBlock: vi.fn(),
    writeToolCall: vi.fn(),
    writeToolResult: vi.fn(),
    writeDiff: vi.fn(),
    writeWarning: vi.fn(),
    writeError: vi.fn(),
    writeInfo: vi.fn(),
    clear: vi.fn(),
    render: vi.fn(),
  } as never as TerminalRenderer;
}

function makeReader(answers: string[]): ReadlineInputReader {
  let i = 0;
  return {
    readLine: vi.fn(async () => {
      if (i >= answers.length) throw new Error('EOF');
      return answers[i++] ?? '';
    }),
    close: vi.fn(async () => {}),
  } as never as ReadlineInputReader;
}

// ── shouldSkipMenu ──────────────────────────────────────────────────────

describe('shouldSkipMenu', () => {
  it('skips when --no-menu is set', () => {
    expect(shouldSkipMenu([], { 'no-menu': true }, [])).toBe(true);
  });

  it('skips when --webui is set', () => {
    expect(shouldSkipMenu([], { webui: true }, [])).toBe(true);
  });

  it('skips when --vibeui is set', () => {
    expect(shouldSkipMenu([], { vibeui: true }, [])).toBe(true);
  });

  it('skips when --hq is set', () => {
    expect(shouldSkipMenu([], { hq: true }, [])).toBe(true);
  });

  it('skips when --no-interactive is set', () => {
    expect(shouldSkipMenu([], { 'no-interactive': true }, [])).toBe(true);
  });

  it('skips when --skip is set', () => {
    expect(shouldSkipMenu([], { skip: true }, [])).toBe(true);
  });

  it('skips when --prompt <text> is provided', () => {
    expect(shouldSkipMenu([], { prompt: 'explain x' }, [])).toBe(true);
  });

  it('skips when a positional arg is present (one-shot query)', () => {
    expect(shouldSkipMenu([], {}, ['refactor', 'src/foo.ts'])).toBe(true);
  });

  it('skips when first positional is a known subcommand', () => {
    for (const sub of ['auth', 'init', 'mcp', 'plugin', 'doctor', 'version']) {
      expect(shouldSkipMenu([], {}, [sub]), `should skip subcommand "${sub}"`).toBe(true);
    }
  });

  it('does NOT skip on plain TTY invocation with no flags', () => {
    // Force a "TTY" environment so the predicate has no reason to skip.
    const originalIsTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, 'isTTY', {
      value: true,
      configurable: true,
    });
    try {
      expect(shouldSkipMenu([], {}, [])).toBe(false);
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', {
        value: originalIsTTY,
        configurable: true,
      });
    }
  });

  it('skips when a flag already chose the terminal or the work', () => {
    const originalIsTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
    try {
      for (const flags of [
        { tui: true },
        { 'no-tui': true },
        { resume: true },
        { resume: 'session-id' },
        { continue: true },
        { recover: true },
        { goal: 'ship it' },
        { ask: 'what is this' },
      ]) {
        expect(shouldSkipMenu([], flags as never, []), JSON.stringify(flags)).toBe(true);
      }
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', {
        value: originalIsTTY,
        configurable: true,
      });
    }
  });

  it('skips when stdin is not a TTY (no flags needed)', () => {
    const originalIsTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, 'isTTY', {
      value: false,
      configurable: true,
    });
    try {
      expect(shouldSkipMenu([], {}, [])).toBe(true);
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', {
        value: originalIsTTY,
        configurable: true,
      });
    }
  });
});

// ── applyLaunchMenuToArgv ───────────────────────────────────────────────

describe('applyLaunchMenuToArgv', () => {
  it('returns argv unchanged for cancelled results', () => {
    expect(
      applyLaunchMenuToArgv(['--no-banner'], {
        mode: 'tui-repl',
        cancelled: true,
      }),
    ).toEqual(['--no-banner']);
  });

  it('appends --tui for tui results', () => {
    expect(
      applyLaunchMenuToArgv(['--yolo'], {
        mode: 'tui',
        cancelled: false,
      }),
    ).toEqual(['--yolo', '--tui']);
  });

  it('appends --no-tui for repl results', () => {
    expect(
      applyLaunchMenuToArgv(['--yolo'], {
        mode: 'repl',
        cancelled: false,
      }),
    ).toEqual(['--yolo', '--no-tui']);
  });

  it('returns argv unchanged for tui-repl results', () => {
    expect(
      applyLaunchMenuToArgv(['--yolo'], {
        mode: 'tui-repl',
        cancelled: false,
      }),
    ).toEqual(['--yolo']);
  });

  it('appends --webui and --port for webui results', () => {
    expect(
      applyLaunchMenuToArgv([], {
        mode: 'webui',
        port: 3500,
        cancelled: false,
      }),
    ).toEqual(['--port=3500', '--webui']);
  });

  it('appends --vibeui and --port for vibeui results', () => {
    expect(
      applyLaunchMenuToArgv([], {
        mode: 'vibeui',
        port: 3501,
        cancelled: false,
      }),
    ).toEqual(['--port=3501', '--vibeui']);
  });

  it('appends --hq and --port for hq results', () => {
    expect(
      applyLaunchMenuToArgv([], {
        mode: 'hq',
        port: 3502,
        cancelled: false,
      }),
    ).toEqual(['--port=3502', '--hq']);
  });

  it('omits --port when result has no port', () => {
    expect(
      applyLaunchMenuToArgv([], {
        mode: 'webui',
        cancelled: false,
      }),
    ).toEqual(['--webui']);
  });

  it('includes --host when result has one', () => {
    expect(
      applyLaunchMenuToArgv([], {
        mode: 'hq',
        port: 3499,
        host: '0.0.0.0',
        cancelled: false,
      }),
    ).toEqual(['--port=3499', '--host=0.0.0.0', '--hq']);
  });

  it('does not mutate the input argv array', () => {
    const original = ['--yolo'];
    applyLaunchMenuToArgv(original, {
      mode: 'webui',
      port: 3456,
      cancelled: false,
    });
    expect(original).toEqual(['--yolo']);
  });
});

// ── toPersistedMenuChoice ───────────────────────────────────────────────

describe('toPersistedMenuChoice', () => {
  it('returns undefined for cancelled results', () => {
    expect(toPersistedMenuChoice({ mode: 'webui', cancelled: true })).toBeUndefined();
  });

  it('returns undefined for tui / repl / tui-repl results (owned by inner prompts)', () => {
    expect(toPersistedMenuChoice({ mode: 'tui', cancelled: false })).toBeUndefined();
    expect(toPersistedMenuChoice({ mode: 'repl', cancelled: false })).toBeUndefined();
    expect(toPersistedMenuChoice({ mode: 'tui-repl', cancelled: false })).toBeUndefined();
  });

  it('persists a valid webui choice with port and host', () => {
    expect(
      toPersistedMenuChoice({
        mode: 'webui',
        port: 3500,
        host: '127.0.0.1',
        cancelled: false,
      }),
    ).toEqual({ mode: 'webui', port: 3500, host: '127.0.0.1' });
  });

  it('drops out-of-range port (>65535)', () => {
    expect(
      toPersistedMenuChoice({
        mode: 'webui',
        port: 70000,
        cancelled: false,
      }),
    ).toEqual({ mode: 'webui' });
  });

  it('drops out-of-range port (0 or negative)', () => {
    expect(
      toPersistedMenuChoice({
        mode: 'hq',
        port: 0,
        cancelled: false,
      }),
    ).toEqual({ mode: 'hq' });
  });

  it('drops empty host string', () => {
    expect(
      toPersistedMenuChoice({
        mode: 'vibeui',
        port: 3476,
        host: '',
        cancelled: false,
      }),
    ).toEqual({ mode: 'vibeui', port: 3476 });
  });
});

// ── runLaunchMenu — TTY-gated branches ──────────────────────────────────

describe('runLaunchMenu', () => {
  let originalIsTTY: boolean | undefined;
  beforeEach(() => {
    originalIsTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, 'isTTY', {
      value: true,
      configurable: true,
    });
  });
  afterEach(() => {
    Object.defineProperty(process.stdin, 'isTTY', {
      value: originalIsTTY,
      configurable: true,
    });
  });

  it('returns null when --no-menu is set', async () => {
    const renderer = makeRenderer();
    const reader = makeReader([]);
    const result = await runLaunchMenu({
      argv: [],
      flags: { 'no-menu': true },
      positional: [],
      renderer,
      reader,
    });
    expect(result).toBeNull();
  });

  it('selects webui with the user-typed port', async () => {
    const renderer = makeRenderer();
    // Mode pick (3), port (3500), host (Enter → default)
    const reader = makeReader(['3', '3500', '']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
    });
    expect(result).not.toBeNull();
    expect(result!.mode).toBe('webui');
    expect(result!.port).toBe(3500);
    expect(result!.cancelled).toBe(false);
  });

  it('falls back to default port on Enter', async () => {
    const renderer = makeRenderer();
    const reader = makeReader(['5', '', '']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
    });
    expect(result).not.toBeNull();
    expect(result!.mode).toBe('hq');
    // Default HQ port is 3499 (matches packages/cli/src/hq-server.ts).
    expect(result!.port).toBe(3499);
    expect(result!.host).toBe('0.0.0.0');
  });

  it('cancels when user types q at the mode prompt', async () => {
    const renderer = makeRenderer();
    const reader = makeReader(['q']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
    });
    expect(result).not.toBeNull();
    expect(result!.cancelled).toBe(true);
  });

  it('falls back to tui when user enters garbage', async () => {
    const renderer = makeRenderer();
    const reader = makeReader(['banana']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
    });
    expect(result).not.toBeNull();
    expect(result!.mode).toBe('tui');
    expect(result!.cancelled).toBe(false);
  });

  it('opens the installed Desktop from the menu without asking to install', async () => {
    const renderer = makeRenderer();
    const reader = makeReader(['desktop']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
      locateDesktop: () => ({
        status: 'found',
        install: { source: 'installed', app: '/opt/app', engine: '/opt/engine' },
      }),
    });
    expect(result).toEqual({ mode: 'desktop', action: 'open', cancelled: false });
    expect(renderer.write).toHaveBeenCalledWith(
      expect.stringContaining('installed · open the app'),
    );
    expect(reader.readLine).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['y', false],
    ['', true],
    ['q', true],
  ] as const)('asks before installing Desktop (%s)', async (answer, cancelled) => {
    const reader = makeReader(['6', answer]);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer: makeRenderer(),
      reader,
    });
    expect(result).toEqual({ mode: 'desktop', action: 'install', cancelled });
    expect(reader.readLine).toHaveBeenLastCalledWith(
      expect.stringContaining('Install and open'),
      expect.objectContaining({ defaultAnswer: 'n' }),
    );
    expect(toPersistedMenuChoice(result!)).toBeUndefined();
  });

  it.each([
    ['1', '127.0.0.1'],
    ['2', '0.0.0.0'],
    ['3', '100.64.5.6'],
    ['tailscale', '100.64.5.6'],
  ])('offers local, wildcard and Tailscale addresses (%s)', async (answer, host) => {
    const renderer = makeRenderer();
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader: makeReader(['3', '3457', answer]),
      detectTailscale: async () => ({
        state: 'connected',
        addresses: ['100.64.5.6'],
        bindAddress: '100.64.5.6',
      }),
    });
    expect(result).toEqual({ mode: 'webui', port: 3457, host, cancelled: false });
    expect(renderer.write).toHaveBeenCalledWith(expect.stringContaining('http://100.64.5.6:3457'));
  });

  it('does not offer a Tailscale binding without a local address and honors cancel', async () => {
    const renderer = makeRenderer();
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader: makeReader(['4', '', '3', 'q']),
      detectTailscale: async () => ({ state: 'disconnected', addresses: [] }),
    });
    expect(result).toEqual({ mode: 'vibeui', cancelled: true });
    expect(renderer.writeWarning).toHaveBeenCalledWith(
      expect.stringContaining('No Tailscale address'),
    );
  });

  it('skips port/host prompts for tui and repl', async () => {
    const renderer = makeRenderer();
    const reader = makeReader(['1']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
    });
    expect(result).not.toBeNull();
    expect(result!.mode).toBe('tui');
    expect(result!.port).toBeUndefined();
    // Only ONE readLine call (the mode prompt) — no port/host follow-ups.
    expect((reader.readLine as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);

    const replReader = makeReader(['2']);
    const replResult = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader: replReader,
    });
    expect(replResult).not.toBeNull();
    expect(replResult!.mode).toBe('repl');
    expect(replResult!.port).toBeUndefined();
    expect((replReader.readLine as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it('summary gate "Y" reuses lastChoice without re-asking the mode prompt', async () => {
    const renderer = makeRenderer();
    const reader = makeReader(['y']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
      lastChoice: { mode: 'webui', port: 8080, host: '127.0.0.1' },
    });
    expect(result).not.toBeNull();
    expect(result!.mode).toBe('webui');
    expect(result!.port).toBe(8080);
    expect(result!.host).toBe('127.0.0.1');
    // Only ONE readLine call — the summary gate. No mode / port / host prompts.
    expect((reader.readLine as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it('summary gate "n" falls through to the numbered menu', async () => {
    const renderer = makeRenderer();
    // 'n' → re-prompt mode (4) → port (Enter) → host (Enter)
    const reader = makeReader(['n', '4', '', '']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
      lastChoice: { mode: 'webui', port: 8080 },
    });
    expect(result).not.toBeNull();
    expect(result!.mode).toBe('vibeui');
    expect(result!.port).toBe(3476); // default VibeUI port, now menu entry 4
  });

  it('summary gate "q" cancels', async () => {
    const renderer = makeRenderer();
    const reader = makeReader(['q']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
      lastChoice: { mode: 'hq', port: 3499 },
    });
    expect(result).not.toBeNull();
    expect(result!.cancelled).toBe(true);
  });

  it('re-prompts on invalid port then accepts a valid one', async () => {
    const renderer = makeRenderer();
    // Mode (3) → invalid port → valid port → host (Enter)
    const reader = makeReader(['3', '99999', '3500', '']);
    const result = await runLaunchMenu({
      argv: [],
      flags: {},
      positional: [],
      renderer,
      reader,
    });
    expect(result).not.toBeNull();
    expect(result!.mode).toBe('webui');
    expect(result!.port).toBe(3500);
    // writeWarning should have fired at least once.
    expect(renderer.writeWarning as ReturnType<typeof vi.fn>).toHaveBeenCalled();
  });
});

// ── persistMenuChoice ───────────────────────────────────────────────────

describe('persistMenuChoice', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-menu-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('writes a fresh config file when none exists', async () => {
    const { persistMenuChoice } = await import('../src/boot/launch-menu.js');
    const cfgPath = path.join(tmpDir, 'config.json');
    await persistMenuChoice(cfgPath, {
      mode: 'webui',
      port: 3500,
      host: '127.0.0.1',
    });
    const written = JSON.parse(await fs.readFile(cfgPath, 'utf8'));
    expect(written.launch.menuChoice).toEqual({
      mode: 'webui',
      port: 3500,
      host: '127.0.0.1',
    });
  });

  it('preserves existing launch keys when merging menuChoice', async () => {
    const { persistMenuChoice } = await import('../src/boot/launch-menu.js');
    const cfgPath = path.join(tmpDir, 'config.json');
    await fs.writeFile(
      cfgPath,
      JSON.stringify({ launch: { mode: 'tui', autonomy: 'auto' }, yolo: true }),
    );
    await persistMenuChoice(cfgPath, { mode: 'hq', port: 3499 });
    const written = JSON.parse(await fs.readFile(cfgPath, 'utf8'));
    expect(written.launch.mode).toBe('tui');
    expect(written.launch.autonomy).toBe('auto');
    expect(written.launch.menuChoice).toEqual({ mode: 'hq', port: 3499 });
    expect(written.yolo).toBe(true);
  });

  it('refuses to overwrite a corrupt config file', async () => {
    const { persistMenuChoice } = await import('../src/boot/launch-menu.js');
    const cfgPath = path.join(tmpDir, 'config.json');
    await fs.writeFile(cfgPath, '{not valid json');
    await expect(persistMenuChoice(cfgPath, { mode: 'webui', port: 3456 })).rejects.toThrow(
      /corrupt config/,
    );
  });
});
