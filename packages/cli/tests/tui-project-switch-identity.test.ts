import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Config } from '@wrongstack/contracts/types';
import { createProjectPermissionPolicy } from '@wrongstack/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  delete: vi.fn(),
  buildPrompt: vi.fn(),
  setQueuedMessagesSnapshot: vi.fn(),
  reserveResume: vi.fn(),
  activateClaim: vi.fn(),
  cancelClaim: vi.fn(),
}));

vi.mock('@wrongstack/core/storage', async (original) => {
  const actual = await original<typeof import('@wrongstack/core/storage')>();
  return {
    ...actual,
    DefaultSessionStore: class {
      create = mocks.create;
      delete = mocks.delete;
    },
    getSessionRegistry: () => ({ reserveResume: mocks.reserveResume }),
  };
});

vi.mock('@wrongstack/core/agent', async (original) => {
  const actual = await original<typeof import('@wrongstack/core/agent')>();
  return {
    ...actual,
    DefaultSystemPromptBuilder: class {
      build = mocks.buildPrompt;
    },
    setQueuedMessagesSnapshot: mocks.setQueuedMessagesSnapshot,
  };
});

import { resetAgoraHostForTests } from '../src/agora/host-protocol.js';
import {
  leaveForProject,
  runningProjectWork,
  switchProjectInPlace,
} from '../src/boot/tui-project-switch.js';
import { scheduleProjectSuccessor } from '../src/services/project-successor.js';

vi.mock('../src/services/project-successor.js', () => ({ scheduleProjectSuccessor: vi.fn() }));

function writer(id: string) {
  return {
    id,
    append: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  };
}

describe('TUI project switch identity', () => {
  let root: string;
  let targetRoot: string;
  let originalCwd: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    vi.mocked(scheduleProjectSuccessor).mockClear();
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-tui-project-switch-'));
    targetRoot = path.join(root, 'target-project');
    await fs.mkdir(targetRoot, { recursive: true });
    mocks.create.mockReset();
    mocks.delete.mockReset().mockResolvedValue(undefined);
    mocks.buildPrompt.mockReset().mockResolvedValue('new system prompt');
    mocks.setQueuedMessagesSnapshot.mockReset();
    mocks.activateClaim.mockReset().mockResolvedValue(undefined);
    mocks.cancelClaim.mockReset().mockResolvedValue(undefined);
    mocks.reserveResume.mockReset().mockResolvedValue({
      activate: mocks.activateClaim,
      cancel: mocks.cancelClaim,
    });
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    resetAgoraHostForTests();
    await fs.rm(root, { recursive: true, force: true });
  });

  function makeHarness() {
    const events = new EventBus();
    vi.spyOn(events, 'emitCustom');
    vi.spyOn(events, 'emit');
    const oldWriter = writer('2026-07-27/sess_old');
    const nextWriter = writer('2026-07-27/sess_new');
    mocks.create.mockResolvedValue(nextWriter);
    const activateSessionIdentity = vi.fn(async () => undefined);
    const state = {
      projectRoot: path.join(root, 'old-project'),
      wpaths: {
        globalRoot: path.join(root, 'global'),
        globalConfig: path.join(root, 'global', 'config.json'),
      },
      activeSessionStore: {},
      activateSessionIdentity,
      detachActiveTodosCheckpoint: vi.fn(),
      autonomousCoordinator: null,
      coordinatorRun: null,
      coordinatorEvents: new Set(),
    };
    const context = {
      activeRunSessionId: undefined,
      session: oldWriter,
      model: 'test-model',
      provider: { id: 'test-provider' },
      cwd: state.projectRoot,
      projectRoot: state.projectRoot,
      workingDir: state.projectRoot,
      state: {
        replaceMessages: vi.fn(),
        replaceTodos: vi.fn(),
        setMeta: vi.fn(),
      },
      clearFileTracking: vi.fn(),
      tokenCounter: { reset: vi.fn() },
      meta: {},
      traceId: 'trace-test',
      systemPrompt: 'old system prompt',
    };
    const tokenCounter = {
      total: vi.fn(() => ({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })),
    };
    const permissions = createProjectPermissionPolicy({
      projectRoot: state.projectRoot,
      trustFile: path.join(root, 'old-trust.json'),
      config: {} as Config,
    })();
    const switchContext = {
      state,
      context,
      events,
      agent: {
        tools: { list: vi.fn(() => []) },
        container: { resolve: () => permissions, has: () => false },
      },
      runningWork: vi.fn((): string | null => null),
      config: { provider: 'test-provider', systemPrompt: {} },
      tokenCounter,
      modeId: undefined,
      modeStore: undefined,
      memoryStore: undefined,
      skillLoader: undefined,
      attachTodosCheckpoint: vi.fn(() => vi.fn()),
    };
    return {
      switchContext,
      permissions,
      state,
      context,
      oldWriter,
      nextWriter,
      activateSessionIdentity,
    };
  }

  it('moves registry identity with the new project before committing the switch', async () => {
    const h = makeHarness();

    await expect(
      switchProjectInPlace(h.switchContext as never, targetRoot, 'Target Project'),
    ).resolves.toBeNull();

    expect(h.activateSessionIdentity).toHaveBeenCalledWith(
      h.nextWriter.id,
      expect.objectContaining({
        projectRoot: targetRoot,
        projectName: 'Target Project',
        workingDir: targetRoot,
      }),
    );
    expect(h.state.projectRoot).toBe(targetRoot);
    expect(process.cwd()).toBe(targetRoot);
    expect(h.context.cwd).toBe(targetRoot);
    expect(h.context.projectRoot).toBe(targetRoot);
    expect(h.context.workingDir).toBe(targetRoot);
    expect(mocks.buildPrompt).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: targetRoot, projectRoot: targetRoot }),
    );
    expect(h.switchContext.events.emitCustom).toHaveBeenCalledWith(
      'project.switched',
      expect.objectContaining({ to: targetRoot, sessionId: h.nextWriter.id }),
    );
    expect(h.context.session).toBe(h.nextWriter);
    expect(h.switchContext.events.emit).toHaveBeenCalledWith('session.started', {
      id: h.nextWriter.id,
      sessionId: h.nextWriter.id,
    });
    expect(h.oldWriter.close).toHaveBeenCalledOnce();
  });

  it('puts the permission rules of the new project in force', async () => {
    const rules = { schemaVersion: 1, rules: [{ directory: 'src/**', denyTools: ['write'] }] };
    await fs.mkdir(path.join(targetRoot, '.wrongstack'));
    await fs.writeFile(
      path.join(targetRoot, '.wrongstack', 'directory-rules.json'),
      JSON.stringify(rules),
    );
    const h = makeHarness();
    expect(h.permissions.getPolicy().rules).toHaveLength(0);

    await expect(
      switchProjectInPlace(h.switchContext as never, targetRoot, 'Target Project'),
    ).resolves.toBeNull();
    expect(h.permissions.getPolicy().rules).toHaveLength(1);
  });

  it('stays in the old project when the new one has a broken rule file', async () => {
    await fs.mkdir(path.join(targetRoot, '.wrongstack'));
    await fs.writeFile(path.join(targetRoot, '.wrongstack', 'directory-rules.json'), '{');
    const h = makeHarness();
    await expect(
      switchProjectInPlace(h.switchContext as never, targetRoot, 'Target Project'),
    ).resolves.toContain('Invalid directory permission policy');
    expect(mocks.create).not.toHaveBeenCalled();
    expect(h.context.projectRoot).toBe(h.state.projectRoot);
    expect(h.state.projectRoot).not.toBe(targetRoot);
  });

  it('refuses while the agent or background work of the project runs', async () => {
    const h = makeHarness();
    Object.assign(h.context, { activeRunSessionId: 'sess_old' });
    await expect(
      switchProjectInPlace(h.switchContext as never, targetRoot, 'Target Project'),
    ).resolves.toContain('the agent is working');

    Object.assign(h.context, { activeRunSessionId: undefined });
    h.switchContext.runningWork.mockReturnValue('2 subagent(s)');
    await expect(
      switchProjectInPlace(h.switchContext as never, targetRoot, 'Target Project'),
    ).resolves.toContain('2 subagent(s)');
    expect(mocks.create).not.toHaveBeenCalled();
    expect(h.context.session).toBe(h.oldWriter);
  });

  it('undoes the switch when a run starts while it is being prepared', async () => {
    const h = makeHarness();
    h.activateSessionIdentity.mockImplementationOnce(async () => {
      Object.assign(h.context, { activeRunSessionId: 'sess_old' });
      return undefined;
    });
    await expect(
      switchProjectInPlace(h.switchContext as never, targetRoot, 'Target Project'),
    ).resolves.toContain('started working');
    expect(h.context.session).toBe(h.oldWriter);
    expect(h.activateSessionIdentity).toHaveBeenLastCalledWith(h.oldWriter.id, expect.anything());
    expect(mocks.delete).toHaveBeenCalledWith(h.nextWriter.id);
  });

  it('leaves for another project only when nothing runs here', async () => {
    const h = makeHarness();
    const leave = (target = targetRoot) =>
      leaveForProject(h.switchContext, target, 'Target Project');
    await expect(leave(path.join(root, 'missing'))).resolves.toContain('not a directory');
    h.switchContext.runningWork.mockReturnValueOnce('1 subagent(s)');
    await expect(leave()).resolves.toContain('1 subagent(s)');
    Object.assign(h.context, { activeRunSessionId: 'sess_old' });
    await expect(leave()).resolves.toContain('the agent is working');
    Object.assign(h.context, { activeRunSessionId: undefined });
    expect(scheduleProjectSuccessor).not.toHaveBeenCalled();
    await expect(leave()).resolves.toEqual({ restart: true });
    expect(scheduleProjectSuccessor).toHaveBeenCalledWith({
      root: targetRoot,
      name: 'Target Project',
      from: { root: h.state.projectRoot, sessionId: h.oldWriter.id },
    });
    // Nothing of this process moves; a new one boots in the project.
    expect(h.context.session).toBe(h.oldWriter);
    expect(h.context.projectRoot).not.toBe(targetRoot);
    expect(process.cwd()).toBe(originalCwd);
  });

  it('leaves to resume a session only when nothing else has it open', async () => {
    const h = makeHarness();
    const resume = () => leaveForProject(h.switchContext, targetRoot, 'T', 'sess_far');
    mocks.reserveResume.mockRejectedValueOnce(new Error('session is live (pid 7)'));
    await expect(resume()).resolves.toContain('session is live (pid 7)');
    expect(scheduleProjectSuccessor).not.toHaveBeenCalled();

    const cancel = vi.fn(async () => undefined);
    mocks.reserveResume.mockResolvedValueOnce({ cancel });
    await expect(resume()).resolves.toEqual({ restart: true });
    expect(mocks.reserveResume).toHaveBeenLastCalledWith(
      expect.objectContaining({ sessionId: 'sess_far', projectRoot: targetRoot }),
    );
    // The new process has to be able to take it.
    expect(cancel).toHaveBeenCalledOnce();
    expect(scheduleProjectSuccessor).toHaveBeenCalledWith({
      root: targetRoot,
      name: 'T',
      sessionId: 'sess_far',
      from: { root: h.state.projectRoot, sessionId: h.oldWriter.id },
    });
  });

  it('stays put when background work starts during the resume check', async () => {
    const h = makeHarness();
    mocks.reserveResume.mockImplementationOnce(async () => {
      h.switchContext.runningWork.mockReturnValue('1 subagent(s)');
      return { cancel: mocks.cancelClaim };
    });

    await expect(leaveForProject(h.switchContext, targetRoot, 'T', 'sess_far')).resolves.toContain(
      '1 subagent(s)',
    );
    expect(mocks.cancelClaim).toHaveBeenCalledOnce();
    expect(scheduleProjectSuccessor).not.toHaveBeenCalled();
  });

  it('stays put when Agora owns the terminal', async () => {
    const h = makeHarness();
    resetAgoraHostForTests({ source: 'env', socket: 's', token: 't' });
    const refusal = expect.stringContaining('This terminal belongs to this project in Agora.');
    await expect(leaveForProject(h.switchContext, targetRoot, 'T')).resolves.toEqual(refusal);
    // The way a session of another worktree is resumed.
    await expect(leaveForProject(h.switchContext, targetRoot, 'T', 'sess_far')).resolves.toEqual(
      refusal,
    );
    expect(mocks.reserveResume).not.toHaveBeenCalled();
    await expect(switchProjectInPlace(h.switchContext as never, targetRoot, 'T')).resolves.toEqual(
      refusal,
    );
    expect(scheduleProjectSuccessor).not.toHaveBeenCalled();
    expect(h.activateSessionIdentity).not.toHaveBeenCalled();
    expect(h.context.session).toBe(h.oldWriter);
    expect(h.oldWriter.close).not.toHaveBeenCalled();
    expect(process.cwd()).toBe(originalCwd);

    // A fresh session of its own project moves nothing out of Agora's sight.
    await fs.mkdir(h.state.projectRoot, { recursive: true });
    await expect(
      switchProjectInPlace(h.switchContext as never, h.state.projectRoot, 'Old'),
    ).resolves.toBeNull();
  });

  it('names the work that still runs', () => {
    const engine = (currentState: string) => () => ({ currentState });
    expect(
      runningProjectWork({
        director: { status: () => ({ subagents: [{ status: 'running' }, { status: 'idle' }] }) },
        getEternalEngine: engine('running'),
        getParallelEngine: engine('running'),
      }),
    ).toBe('1 subagent(s), the eternal engine, the parallel engine');
    expect(
      runningProjectWork({
        director: { status: () => ({ subagents: [{ status: 'idle' }] }) },
        getEternalEngine: engine('stopped'),
        getParallelEngine: undefined,
      }),
    ).toBeNull();
  });

  it('keeps the old project active and deletes the fresh writer when claim fails', async () => {
    const h = makeHarness();
    h.activateSessionIdentity.mockRejectedValue(new Error('registry unavailable'));

    const message = await switchProjectInPlace(
      h.switchContext as never,
      targetRoot,
      'Target Project',
    );

    expect(message).toContain('registry unavailable');
    expect(h.state.projectRoot).not.toBe(targetRoot);
    expect(h.context.session).toBe(h.oldWriter);
    expect(h.nextWriter.close).toHaveBeenCalledOnce();
    expect(mocks.delete).toHaveBeenCalledWith(h.nextWriter.id);
    expect(h.switchContext.events.emit).not.toHaveBeenCalledWith(
      'session.started',
      expect.anything(),
    );
    expect(process.cwd()).toBe(originalCwd);
  });
});
