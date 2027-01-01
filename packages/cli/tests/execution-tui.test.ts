import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAgoraHostForTests } from '../src/agora/host-protocol.js';
import type { ExecuteDeps } from '../src/execute-deps.js';
import { type ExecutionTuiLocals, runExecutionTui } from '../src/execution-tui.js';
import { switchInPlace } from '../src/services/in-place-project-switch.js';

const terminal = vi.hoisted(() => ({
  run: vi.fn(),
  inPlace: vi.fn(),
  leave: vi.fn(),
  resume: vi.fn(),
  worktrees: vi.fn(),
}));
vi.mock('../src/boot/dispatch-tui.js', () => ({ runTuiDispatch: terminal.run }));
vi.mock('../src/boot/tui-project-switch.js', () => ({
  switchProjectInPlace: terminal.inPlace,
  leaveForProject: terminal.leave,
}));
vi.mock('../src/tui-resume-callback.js', () => ({
  createTuiResumeCallback: () => terminal.resume,
}));
vi.mock('../src/boot/tui-live-sessions.js', () => ({ getLiveSessions: async () => [] }));
vi.mock('@wrongstack/worktree', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@wrongstack/worktree')>()),
  listGitWorktrees: terminal.worktrees,
}));

beforeEach(() => {
  vi.clearAllMocks();
  terminal.run.mockReset();
  terminal.inPlace.mockResolvedValue(null);
  terminal.leave.mockResolvedValue({ restart: true });
  // Host mode is process-wide captured state; never leak it between tests.
  resetAgoraHostForTests();
});

function fixture() {
  const events = new EventBus();
  const context = { model: 'model', provider: { id: 'provider' }, meta: {} };
  const config = {
    provider: 'provider',
    model: 'model',
    features: { autonomousCoordination: false },
  };
  const agent = {
    ctx: context,
    disableInteractiveConfirmation: vi.fn(),
    tools: { list: () => [] },
  };
  const renderer = { setTuiActive: vi.fn() };
  const deps = {
    core: {
      agent,
      events,
      config,
      configStore: { get: () => config, update: vi.fn() },
      flags: {},
    },
    session: {
      session: { id: 'boot' },
      context,
      attachments: { clear: async () => {} },
      // Host mode adopts the default mesh server name and subscribes to its
      // notifications even when none is configured.
      mcpRegistry: { describe: () => [], subscribeServerNotifications: () => () => {} },
    },
    provider: {},
    ui: { renderer },
    fleet: {},
    controllers: {},
  } as unknown as ExecuteDeps;
  const local = {
    wpaths: { projectSessions: 'sessions', profileConfig: () => 'profile.json' },
    projectRoot: 'project',
    profileName: 'default',
    setCoordinatorStop: vi.fn(),
  } as unknown as ExecutionTuiLocals;
  return { deps, local, renderer, agent, events };
}

describe('interactive execution host', () => {
  it('switches equivalent project paths in place without exiting', async () => {
    const { deps, local } = fixture();
    terminal.run.mockImplementation(async () => {
      const result = await switchInPlace('project/subdir/..', 'Current');
      expect(result?.message).toContain('Switched project: Current');
      expect(result?.exit).toBeUndefined();
      return 0;
    });
    await runExecutionTui(deps, local);
    expect(terminal.inPlace).toHaveBeenCalledExactlyOnceWith(
      expect.any(Object),
      path.resolve('project'),
      'Current',
    );
    expect(terminal.leave).not.toHaveBeenCalled();
  });

  it('hands off a different project and requests terminal exit', async () => {
    const { deps, local } = fixture();
    terminal.run.mockImplementation(async () => {
      await expect(switchInPlace('project/../other', 'Other')).resolves.toMatchObject({
        exit: true,
      });
      return 0;
    });
    await runExecutionTui(deps, local);
    expect(terminal.leave).toHaveBeenCalledExactlyOnceWith(
      expect.any(Object),
      path.resolve('other'),
      'Other',
    );
    expect(terminal.inPlace).not.toHaveBeenCalled();
  });

  it('hands the project of another live session to the same exit, or its refusal', async () => {
    const { deps, local } = fixture();
    terminal.leave.mockResolvedValueOnce('refused');
    terminal.run.mockImplementation(async (options) => {
      await expect(options.onSwitchToSession('live', '/other', 'Other')).resolves.toBe('refused');
      await expect(options.onSwitchToSession('live', '/other', 'Other')).resolves.toEqual({
        restart: true,
      });
      return 0;
    });
    await runExecutionTui(deps, local);
    expect(terminal.leave).toHaveBeenCalledWith(expect.any(Object), '/other', 'Other');
  });

  it('leaves for a listed worktree to resume its session there', async () => {
    const { deps, local } = fixture();
    const checkout = path.resolve('feature');
    const list = vi.fn().mockResolvedValue([{ id: 'saved', checkout, messageCount: 2 }]);
    terminal.worktrees.mockResolvedValueOnce([{ root: checkout, current: false }]);
    terminal.run.mockImplementation(async (options) => {
      await options.listSessions();
      await expect(options.onResumeSession('saved')).resolves.toEqual({ restart: true });
      return 0;
    });
    await runExecutionTui(deps, Object.assign(local, { activeSessionStore: { list } }));
    expect(terminal.leave).toHaveBeenCalledExactlyOnceWith(
      expect.any(Object),
      checkout,
      'feature',
      'saved',
    );
    expect(terminal.resume).not.toHaveBeenCalled();
    expect(terminal.inPlace).not.toHaveBeenCalled();
  });

  it('wires session identity and clears restored transcript state before returning the terminal exit code', async () => {
    const { deps, local, renderer, agent } = fixture();
    terminal.run.mockImplementation(async (options) => {
      expect(options.sessionsDir).toBe('sessions');
      expect(options.getSessionId()).toBe('boot');
      const dispatch = vi.fn();
      options.onClearHistory(dispatch);
      expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
        {
          type: 'clearHistory',
          model: 'model',
          provider: 'provider',
          restoredMessages: null,
          restoredToolCalls: null,
          restoredEvents: null,
        },
        { type: 'resetContextChip' },
        { type: 'streamReset' },
        { type: 'toolStreamClear' },
      ]);
      return 7;
    });
    await expect(runExecutionTui(deps, local)).resolves.toEqual({ code: 7 });
    expect(agent.disableInteractiveConfirmation).toHaveBeenCalledOnce();
    expect(renderer.setTuiActive.mock.calls).toEqual([[true], [false]]);
  });

  it('deactivates the renderer and releases auto-wake listeners when terminal rendering fails', async () => {
    const { deps, local, renderer, events } = fixture();
    const initialListeners = events.listenerCount();
    const error = new Error('terminal closed');
    terminal.run.mockRejectedValue(error);
    await expect(runExecutionTui(deps, local)).rejects.toBe(error);
    expect(renderer.setTuiActive.mock.calls).toEqual([[true], [false]]);
    expect(events.listenerCount()).toBe(initialListeners);
  });

  it('pins mid-run messages to btw so the send-mode picker never opens when started by Agora', async () => {
    const { deps, local } = fixture();
    resetAgoraHostForTests({ source: 'flag' });
    terminal.run.mockResolvedValue(0);
    await runExecutionTui(deps, local);
    expect(terminal.run).toHaveBeenCalledOnce();
    expect(terminal.run.mock.calls[0]?.[0]).toMatchObject({ midRunSendMode: 'btw' });
  });

  it('leaves the mid-run send mode to the picker outside host mode', async () => {
    const { deps, local } = fixture();
    terminal.run.mockResolvedValue(0);
    await runExecutionTui(deps, local);
    expect(terminal.run).toHaveBeenCalledOnce();
    expect(terminal.run.mock.calls[0]?.[0]).toMatchObject({ midRunSendMode: undefined });
  });
});
