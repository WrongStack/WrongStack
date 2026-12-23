import type { Config } from '@wrongstack/contracts/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  menu: vi.fn(),
  prompts: vi.fn(),
  persist: vi.fn(),
  stopAsking: vi.fn(async () => false),
  outside: vi.fn(async () => false),
}));
vi.mock('../src/boot/system-prompt-menu.js', () => ({ maybeRunSystemPromptMenu: mocks.menu }));
vi.mock('../src/pre-launch.js', () => ({
  isOutsideProject: mocks.outside,
  runLaunchPrompts: mocks.prompts,
  persistLaunchChoices: mocks.persist,
  promptStopAskingStartupQuestions: mocks.stopAsking,
  LaunchAbortedError: class extends Error {},
}));

import { applyHostTuiDefault } from '../src/boot/execution-mode.js';
import { applyBootLaunchChoices, type BootLaunchInput } from '../src/boot-launch-choices.js';

function fixture(
  overrides: Omit<Partial<BootLaunchInput>, 'config'> & { config?: Partial<Config> } = {},
): BootLaunchInput {
  return {
    isInteractiveTTY: false,
    flags: {},
    config: { yolo: false, launch: { mode: 'tui', autonomy: 'auto' } },
    renderer: { write: vi.fn(), writeWarning: vi.fn() },
    reader: { close: vi.fn() },
    profileConfigPath: 'profile.json',
    wpaths: { globalInstructions: 'global', inProjectInstructions: 'project' },
    projectRoot: 'project',
    ...overrides,
  } as BootLaunchInput;
}

beforeEach(() => {
  mocks.menu.mockResolvedValue({ aborted: false, changed: false });
  mocks.prompts.mockResolvedValue({ mode: 'repl', yolo: false, autonomy: 'off' });
  mocks.persist.mockResolvedValue(undefined);
});

describe('boot launch choices', () => {
  it.each([
    [{}, 'off'],
    [{ autonomy: 'auto' }, 'auto'],
    [{ autonomy: true }, 'auto'],
    [{ autonomy: 'off' }, 'off'],
    [{ autonomy: 'auto', 'no-autonomy': true }, 'off'],
  ] as const)('resolves unattended startup with %j', async (flags, expected) => {
    const input = fixture({ config: {}, flags: { ...flags } });
    await applyBootLaunchChoices(input);
    expect(input.flags.autonomy).toBe(expected);
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it('does not infer opt-in from a saved surface alone', async () => {
    const input = fixture({ isInteractiveTTY: true, config: { launch: { mode: 'tui' } } });
    await applyBootLaunchChoices(input);
    expect(mocks.prompts).toHaveBeenCalledWith(
      expect.objectContaining({
        lastChoices: { mode: 'tui', yolo: false, autonomy: 'off' },
      }),
    );
  });

  it.each([
    ['without saved launch preferences', {}],
    ['with REPL saved', { launch: { mode: 'repl' as const, autonomy: 'off' as const } }],
  ])('honours --tui when prompts are skipped %s', async (_name, config) => {
    const input = fixture({ config, flags: { tui: true, skip: true } });
    await applyBootLaunchChoices(input);
    expect(input.flags.tui).toBe(true);
    expect(input.flags['no-tui']).not.toBe(true);
    expect(mocks.prompts).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it('defaults to REPL with neither a mode flag nor saved launch preferences', async () => {
    const input = fixture({ config: {}, flags: { skip: true } });
    await applyBootLaunchChoices(input);
    expect(input.flags).toMatchObject({ tui: false, 'no-tui': true });
  });

  it('keeps non-Agora skipped launches on their previous surface behavior', async () => {
    const input = fixture({ flags: { skip: true } });
    await applyBootLaunchChoices(input);
    expect(input.flags.tui).not.toBe(true);
    expect(input.flags['no-tui']).not.toBe(true);
    expect(mocks.prompts).not.toHaveBeenCalled();
  });

  it('keeps an explicit --no-tui over the saved TUI preference when prompts are skipped', async () => {
    const input = fixture({ flags: { skip: true, 'no-tui': true } });
    await applyBootLaunchChoices(input);
    expect(input.flags.tui).toBe(false);
    expect(input.flags['no-tui']).toBe(true);
  });

  it('does not turn on the TUI for a skipped single-shot prompt', async () => {
    const input = fixture({ isSingleShot: true, flags: { skip: true } });
    await applyBootLaunchChoices(input);
    expect(input.flags.tui).not.toBe(true);
  });

  it('defaults an Agora host launch to the TUI even without saved launch preferences', async () => {
    const input = fixture({ config: {}, flags: { skip: true, 'from-agora': true } });
    await applyBootLaunchChoices(input);
    expect(input.flags.tui).toBe(true);
    expect(input.flags['no-tui']).not.toBe(true);
  });

  it('keeps an explicit --no-tui in Agora host mode', async () => {
    const input = fixture({
      config: {},
      flags: { skip: true, 'from-agora': true, 'no-tui': true },
    });
    await applyBootLaunchChoices(input);
    expect(input.flags).toMatchObject({ tui: false, 'no-tui': true });
  });

  it('does not force the TUI for an Agora single-shot prompt', async () => {
    const input = fixture({
      isSingleShot: true,
      config: {},
      flags: { skip: true, 'from-agora': true },
    });
    await applyBootLaunchChoices(input);
    expect(input.flags.tui).not.toBe(true);
  });

  it('honours non-interactive autonomy opt-out and explicit REPL mode', async () => {
    const input = fixture({ flags: { 'no-autonomy': true, 'no-tui': true } });
    expect(await applyBootLaunchChoices(input)).toEqual({ kind: 'ok', config: input.config });
    expect(input.flags).toMatchObject({ autonomy: 'off', tui: false, 'no-tui': true });
    expect(mocks.prompts).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it('closes the reader when the system-prompt menu is cancelled', async () => {
    mocks.menu.mockResolvedValue({ aborted: true });
    const input = fixture({ isInteractiveTTY: true });
    expect(await applyBootLaunchChoices(input)).toEqual({ kind: 'exit', code: 0 });
    expect(input.reader.close).toHaveBeenCalledOnce();
    expect(mocks.prompts).not.toHaveBeenCalled();
  });

  it('aligns lastChoices.mode with a launch-menu REPL selection when reuseLast is on', async () => {
    const input = fixture({ isInteractiveTTY: true, flags: { 'no-tui': true } });
    await applyBootLaunchChoices(input);
    expect(mocks.prompts).toHaveBeenCalledWith(
      expect.objectContaining({
        modePinned: 'repl',
        reuseLast: true,
        lastChoices: expect.objectContaining({ mode: 'repl' }),
      }),
    );
  });

  it('preserves the saved TUI preference when WebUI pins the current launch to REPL', async () => {
    const input = fixture({ isInteractiveTTY: true, flags: { webui: true, 'no-tui': true } });
    await applyBootLaunchChoices(input);
    expect(input.flags).toMatchObject({ tui: false, autonomy: 'off' });
    expect(mocks.persist).toHaveBeenCalledWith(
      'profile.json',
      { mode: 'tui', yolo: false, autonomy: 'off' },
      { rememberStartupChoices: undefined },
    );
  });

  it('forwards launch.rememberStartupChoices (default on) to both startup gates', async () => {
    await applyBootLaunchChoices(fixture({ isInteractiveTTY: true }));
    expect(mocks.menu).toHaveBeenLastCalledWith(expect.objectContaining({ reuseLast: true }));
    expect(mocks.prompts).toHaveBeenLastCalledWith(expect.objectContaining({ reuseLast: true }));

    const off = fixture({
      isInteractiveTTY: true,
      config: {
        yolo: false,
        launch: { mode: 'tui', autonomy: 'auto', rememberStartupChoices: false },
      },
    });
    await applyBootLaunchChoices(off);
    expect(mocks.menu).toHaveBeenLastCalledWith(expect.objectContaining({ reuseLast: false }));
    expect(mocks.prompts).toHaveBeenLastCalledWith(expect.objectContaining({ reuseLast: false }));
  });

  it('offers to stop asking only when reuse is off and a question was asked', async () => {
    const offConfig = () => ({
      yolo: false,
      launch: { mode: 'tui' as const, autonomy: 'auto' as const, rememberStartupChoices: false },
    });

    // Reuse on (default) → never offered.
    mocks.stopAsking.mockClear();
    await applyBootLaunchChoices(fixture({ isInteractiveTTY: true }));
    expect(mocks.stopAsking).not.toHaveBeenCalled();

    // Reuse off, launch gate asked, user says yes → persisted + live config on.
    mocks.stopAsking.mockResolvedValueOnce(true);
    const yes = await applyBootLaunchChoices(
      fixture({ isInteractiveTTY: true, config: offConfig() }),
    );
    expect(mocks.stopAsking).toHaveBeenCalledOnce();
    expect(mocks.persist).toHaveBeenLastCalledWith('profile.json', expect.anything(), {
      rememberStartupChoices: true,
    });
    expect(yes).toMatchObject({ config: { launch: { rememberStartupChoices: true } } });

    // Reuse off but every launch field flag-pinned and no prompt menu → nothing asked.
    mocks.stopAsking.mockClear();
    await applyBootLaunchChoices(
      fixture({
        isInteractiveTTY: true,
        config: offConfig(),
        flags: { tui: true, yolo: true, autonomy: 'auto' },
      }),
    );
    expect(mocks.stopAsking).not.toHaveBeenCalled();
  });

  it('continues launching when preference persistence fails', async () => {
    mocks.persist.mockRejectedValue(new Error('read only'));
    expect(await applyBootLaunchChoices(fixture({ isInteractiveTTY: true }))).toMatchObject({
      kind: 'ok',
    });
  });
});

describe('Agora host launch surface', () => {
  it('defaults host mode to the TUI when Agora does not repeat --tui', () => {
    const flags: Record<string, string | boolean> = { 'from-agora': true, skip: true };
    applyHostTuiDefault([], flags);
    expect(flags.tui).toBe(true);
  });

  it('honours --no-tui and keeps one-shot prompts out of the TUI default', () => {
    const noTui: Record<string, string | boolean> = { 'from-agora': true, 'no-tui': true };
    applyHostTuiDefault([], noTui);
    expect(noTui.tui).not.toBe(true);

    const prompted: Record<string, string | boolean> = { 'from-agora': true };
    applyHostTuiDefault(['fix this'], prompted);
    expect(prompted.tui).not.toBe(true);

    const flagPrompt: Record<string, string | boolean> = { 'from-agora': true, prompt: 'fix this' };
    applyHostTuiDefault([], flagPrompt);
    expect(flagPrompt.tui).not.toBe(true);
  });

  it('leaves non-host launches unchanged', () => {
    const flags: Record<string, string | boolean> = { skip: true };
    applyHostTuiDefault([], flags);
    expect(flags.tui).toBeUndefined();
  });
});
