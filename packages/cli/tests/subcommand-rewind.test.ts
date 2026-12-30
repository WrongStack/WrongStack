import { resolveWstackPaths } from '@wrongstack/core/utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock the core's rewinder/store classes — exercised in their own tests.
// Use vi.hoisted so the mock factory can refer to the shared instances.
const mocks = vi.hoisted(() => ({
  rewindConstructor: vi.fn(),
  storeConstructor: vi.fn(),
  registryConstructor: vi.fn(),
  rewindInstance: {
    listCheckpoints: vi.fn(),
    rewindToStart: vi.fn(),
    rewindLastN: vi.fn(),
    rewindToCheckpoint: vi.fn(),
  },
  storeInstance: {
    resume: vi.fn(),
  },
  registryInstance: {
    register: vi.fn(),
    unregister: vi.fn(),
  },
  catalogInstance: {
    call: vi.fn(),
    close: vi.fn(),
  },
}));
const { rewindInstance, storeInstance, registryInstance } = mocks;

vi.mock('@wrongstack/core/storage', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  class FakeRewinder {
    constructor(...args: unknown[]) {
      mocks.rewindConstructor(...args);
    }
    listCheckpoints = mocks.rewindInstance.listCheckpoints;
    rewindToStart = mocks.rewindInstance.rewindToStart;
    rewindLastN = mocks.rewindInstance.rewindLastN;
    rewindToCheckpoint = mocks.rewindInstance.rewindToCheckpoint;
  }
  class FakeStore {
    constructor(...args: unknown[]) {
      mocks.storeConstructor(...args);
    }
    resume = mocks.storeInstance.resume;
  }
  class FakeRegistry {
    constructor(...args: unknown[]) {
      mocks.registryConstructor(...args);
    }
    register = mocks.registryInstance.register;
    unregister = mocks.registryInstance.unregister;
  }
  class FakeCatalogClient {
    call = mocks.catalogInstance.call;
    close = mocks.catalogInstance.close;
  }
  return {
    ...actual,
    DefaultSessionRewinder: FakeRewinder,
    DefaultSessionStore: FakeStore,
    SessionRegistry: FakeRegistry,
    SessionCatalogProjectClient: FakeCatalogClient,
  };
});

import { parseArgs } from '../src/arg-parser.js';
import { rewindCmd } from '../src/subcommands/handlers/rewind.js';
import type { SubcommandDeps } from '../src/subcommands/index.js';

function fakeDeps(overrides: Partial<SubcommandDeps> = {}): SubcommandDeps {
  return {
    config: {} as SubcommandDeps['config'],
    renderer: { write: vi.fn(), writeError: vi.fn() } as unknown as SubcommandDeps['renderer'],
    reader: {} as SubcommandDeps['reader'],
    sessionStore: {
      list: vi.fn().mockResolvedValue([{ id: 'auto-session-1' }]),
    } as unknown as NonNullable<SubcommandDeps['sessionStore']>,
    skillLoader: undefined,
    toolRegistry: undefined,
    modelsRegistry: {} as SubcommandDeps['modelsRegistry'],
    paths: {} as SubcommandDeps['paths'],
    vault: {} as SubcommandDeps['vault'],
    cwd: '/tmp/proj',
    projectRoot: '/tmp/proj',
    userHome: '/tmp',
    flags: {},
    ...overrides,
  };
}

beforeEach(() => {
  mocks.rewindConstructor.mockReset();
  mocks.storeConstructor.mockReset();
  mocks.registryConstructor.mockReset();
  rewindInstance.listCheckpoints.mockReset();
  rewindInstance.rewindToStart.mockReset();
  rewindInstance.rewindLastN.mockReset();
  rewindInstance.rewindToCheckpoint.mockReset();
  storeInstance.resume.mockReset();
  registryInstance.register.mockReset().mockResolvedValue(undefined);
  registryInstance.unregister.mockReset().mockResolvedValue(undefined);
  mocks.catalogInstance.call.mockReset().mockImplementation(async (op: string) => {
    if (op === 'acquire_maintenance') {
      return {
        sessionId: 'auto-session-1',
        operation: 'rewind',
        holderId: `rewind:${process.pid}`,
        leaseId: 'lease-test',
        expiresAt: Date.now() + 60_000,
      };
    }
    return undefined;
  });
  mocks.catalogInstance.close.mockReset().mockResolvedValue(undefined);
});

describe('history-only recovery', () => {
  const run = (argv: string[], deps = fakeDeps()) => {
    const { positional, flags } = parseArgs(['rewind', ...argv]);
    return rewindCmd(positional.slice(1), { ...deps, flags });
  };

  beforeEach(() => {
    rewindInstance.listCheckpoints.mockResolvedValue([{ promptIndex: 0 }, { promptIndex: 3 }]);
  });

  it('previews without opening the writer or taking a lease', async () => {
    const deps = fakeDeps();
    expect(await run(['session-a', '--preview-history-to=0'], deps)).toBe(0);
    expect(deps.renderer.write).toHaveBeenCalledWith(expect.stringContaining('checkpoint 0'));
    expect(mocks.catalogInstance.call).not.toHaveBeenCalled();
    expect(storeInstance.resume).not.toHaveBeenCalled();
    expect(rewindInstance.rewindToCheckpoint).not.toHaveBeenCalled();
  });

  it('truncates the explicit session under maintenance without reverting files', async () => {
    const truncateToCheckpoint = vi.fn().mockResolvedValue(7);
    const close = vi.fn();
    storeInstance.resume.mockResolvedValue({ writer: { truncateToCheckpoint, close } });
    expect(await run(['--history-to', '0', 'session-a'])).toBe(0);
    expect(mocks.catalogInstance.call).toHaveBeenCalledWith(
      'acquire_maintenance',
      expect.objectContaining({ sessionId: 'session-a' }),
    );
    expect(storeInstance.resume).toHaveBeenCalledWith('session-a');
    expect(truncateToCheckpoint).toHaveBeenCalledWith(0, []);
    expect(close).toHaveBeenCalledOnce();
    expect(rewindInstance.rewindToCheckpoint).not.toHaveBeenCalled();
    expect(rewindInstance.rewindToStart).not.toHaveBeenCalled();
    expect(rewindInstance.rewindLastN).not.toHaveBeenCalled();
  });

  it('closes the writer and releases the lease on a refused cut', async () => {
    const close = vi.fn();
    storeInstance.resume.mockResolvedValue({
      writer: {
        truncateToCheckpoint: vi.fn().mockRejectedValue(new Error('branch conflict')),
        close,
      },
    });
    expect(await run(['session-a', '--history-to', '3'])).toBe(1);
    expect(close).toHaveBeenCalledOnce();
    expect(mocks.catalogInstance.call).toHaveBeenLastCalledWith(
      'release_maintenance',
      expect.anything(),
    );
  });

  it.each([
    '--history-to 0',
    's --history-to 1',
    's --history-to -1',
    's --history-to 3.5',
    's --history-to 0 --resume',
    's --history-to 0 --all',
    's --history-to 0 --dry-run',
    's --preview-history-to 0 --to 3',
    's --preview-history-to 0 --history-to 0',
  ])('rejects %s without mutation', async (command) => {
    expect(await run(command.split(' '))).toBe(1);
    expect(storeInstance.resume).not.toHaveBeenCalled();
    expect(rewindInstance.rewindToStart).not.toHaveBeenCalled();
    expect(rewindInstance.rewindToCheckpoint).not.toHaveBeenCalled();
  });
});

describe('rewindCmd', () => {
  it('uses the modern project-scoped sessions directory', async () => {
    rewindInstance.listCheckpoints.mockResolvedValue([]);
    const deps = fakeDeps();

    await rewindCmd(['--list'], deps);

    expect(mocks.rewindConstructor).toHaveBeenCalledWith(
      resolveWstackPaths({ projectRoot: deps.projectRoot }).projectSessions,
      deps.projectRoot,
    );
  });

  it('errors when no sessions available and no id passed', async () => {
    const deps = fakeDeps({
      sessionStore: {
        create: vi.fn(),
        load: vi.fn(),
        resume: vi.fn(),
        list: vi.fn().mockResolvedValue([]),
        delete: vi.fn(),
        clearHistory: vi.fn(),
        prune: vi.fn(),
      } as unknown as NonNullable<SubcommandDeps['sessionStore']>,
    });
    const code = await rewindCmd([], deps);
    expect(code).toBe(1);
    expect(deps.renderer.writeError).toHaveBeenCalledWith('No sessions found.');
  });

  it('errors when sessionStore unavailable and no id passed', async () => {
    const deps = fakeDeps({ sessionStore: undefined });
    const code = await rewindCmd([], deps);
    expect(code).toBe(1);
    expect(deps.renderer.writeError).toHaveBeenCalledWith('No session store available.');
  });

  it('--list with no checkpoints prints empty message', async () => {
    rewindInstance.listCheckpoints.mockResolvedValue([]);
    const deps = fakeDeps();
    const code = await rewindCmd(['--list'], deps);
    expect(code).toBe(0);
    const calls = (deps.renderer.write as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0])
      .join('');
    expect(calls).toContain('No checkpoints');
  });

  it('--list renders checkpoint table with file counts', async () => {
    rewindInstance.listCheckpoints.mockResolvedValue([
      { promptIndex: 0, ts: '2026-01-01', promptPreview: 'first', fileCount: 0 },
      { promptIndex: 1, ts: '2026-01-02', promptPreview: 'second', fileCount: 3 },
      { promptIndex: 2, ts: '2026-01-03', promptPreview: 'third', fileCount: 1 },
    ]);
    const deps = fakeDeps();
    await rewindCmd(['my-session', '--list'], deps);
    const all = (deps.renderer.write as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0])
      .join('');
    expect(all).toContain('first');
    expect(all).toContain('3 files');
    expect(all).toContain('1 file');
  });

  it('shows usage when no action flag passed', async () => {
    const deps = fakeDeps();
    const code = await rewindCmd([], deps);
    expect(code).toBe(1);
    const all = (deps.renderer.write as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0])
      .join('');
    expect(all).toContain('Usage:');
  });

  it('--all calls rewindToStart and reports no-files when empty', async () => {
    rewindInstance.rewindToStart.mockResolvedValue({
      revertedFiles: [],
      errors: [],
      toPromptIndex: 0,
    });
    const deps = fakeDeps();
    const code = await rewindCmd(['--all'], deps);
    expect(code).toBe(0);
    expect(rewindInstance.rewindToStart).toHaveBeenCalledWith('auto-session-1');
    const all = (deps.renderer.write as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0])
      .join('');
    expect(all).toContain('No files to revert');
  });

  it('--all reports reverted files with checkmarks', async () => {
    rewindInstance.rewindToStart.mockResolvedValue({
      revertedFiles: ['src/a.ts', 'src/b.ts'],
      errors: [],
      toPromptIndex: 0,
    });
    const deps = fakeDeps();
    const code = await rewindCmd(['--all'], deps);
    expect(code).toBe(0);
    const all = (deps.renderer.write as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0])
      .join('');
    expect(all).toContain('src/a.ts');
    expect(all).toContain('src/b.ts');
    expect(all).toContain('Reverted 2 file');
  });

  it('--last N rewinds last N', async () => {
    rewindInstance.rewindLastN.mockResolvedValue({
      revertedFiles: ['src/foo.ts'],
      errors: [],
      toPromptIndex: 1,
    });
    const deps = fakeDeps();
    await rewindCmd(['--last', '2'], deps);
    expect(rewindInstance.rewindLastN).toHaveBeenCalledWith('auto-session-1', 2);
  });

  it('--last with invalid N reports usage', async () => {
    const deps = fakeDeps();
    const code = await rewindCmd(['--last', 'abc'], deps);
    expect(code).toBe(1);
    expect(deps.renderer.writeError).toHaveBeenCalledWith('--last requires a positive number');
  });

  it('--last with 0 reports usage', async () => {
    const deps = fakeDeps();
    const code = await rewindCmd(['--last', '0'], deps);
    expect(code).toBe(1);
    expect(deps.renderer.writeError).toHaveBeenCalledWith('--last requires a positive number');
  });

  it('--to <idx> calls rewindToCheckpoint', async () => {
    rewindInstance.rewindToCheckpoint.mockResolvedValue({
      revertedFiles: ['x.ts'],
      errors: [],
      toPromptIndex: 3,
    });
    const deps = fakeDeps();
    await rewindCmd(['--to', '3'], deps);
    expect(rewindInstance.rewindToCheckpoint).toHaveBeenCalledWith('auto-session-1', 3);
  });

  it('--to invalid number reports usage', async () => {
    const deps = fakeDeps();
    const code = await rewindCmd(['--to', 'bad'], deps);
    expect(code).toBe(1);
    expect(deps.renderer.writeError).toHaveBeenCalledWith('--to requires a non-negative number');
  });

  it('--to negative reports usage', async () => {
    const deps = fakeDeps();
    const code = await rewindCmd(['--to', '-1'], deps);
    expect(code).toBe(1);
    expect(deps.renderer.writeError).toHaveBeenCalledWith('--to requires a non-negative number');
  });

  it('--resume after rewind truncates session history', async () => {
    rewindInstance.rewindLastN.mockResolvedValue({
      revertedFiles: ['x.ts'],
      errors: [],
      toPromptIndex: 5,
    });
    const truncate = vi.fn().mockResolvedValue(3);
    const close = vi.fn().mockResolvedValue(undefined);
    storeInstance.resume.mockResolvedValue({
      writer: { truncateToCheckpoint: truncate, close },
    });
    const deps = fakeDeps();
    await rewindCmd(['--last', '1', '--resume'], deps);
    expect(mocks.catalogInstance.call).toHaveBeenCalledWith(
      'acquire_maintenance',
      expect.objectContaining({
        sessionId: 'auto-session-1',
        operation: 'rewind',
      }),
    );
    expect(truncate).toHaveBeenCalledWith(5, ['x.ts']);
    expect(close).toHaveBeenCalled();
    expect(mocks.catalogInstance.call).toHaveBeenCalledWith(
      'release_maintenance',
      expect.any(Object),
    );
  });

  it('--resume with no reverted files still truncates', async () => {
    rewindInstance.rewindToStart.mockResolvedValue({
      revertedFiles: [],
      errors: [],
      toPromptIndex: 0,
    });
    const truncate = vi.fn().mockResolvedValue(0);
    const close = vi.fn().mockResolvedValue(undefined);
    storeInstance.resume.mockResolvedValue({
      writer: { truncateToCheckpoint: truncate, close },
    });
    const deps = fakeDeps();
    const code = await rewindCmd(['--all', '--resume'], deps);
    expect(code).toBe(0);
    expect(truncate).toHaveBeenCalledWith(0, []);
  });

  it('--resume refuses to mutate a session owned by another live PID', async () => {
    mocks.catalogInstance.call.mockRejectedValueOnce(
      new Error('Session auto-session-1 is already open in another running wstack (pid 4242).'),
    );
    const deps = fakeDeps();

    const code = await rewindCmd(['--all', '--resume'], deps);

    expect(code).toBe(1);
    expect(rewindInstance.rewindToStart).not.toHaveBeenCalled();
    expect(storeInstance.resume).not.toHaveBeenCalled();
    expect(deps.renderer.writeError).toHaveBeenCalledWith(
      'Session auto-session-1 is already open in another running wstack (pid 4242).',
    );
    expect(mocks.catalogInstance.close).not.toHaveBeenCalled();
  });

  it('returns 1 when rewind produces errors', async () => {
    rewindInstance.rewindToStart.mockResolvedValue({
      revertedFiles: ['x.ts'],
      errors: ['perm denied'],
      toPromptIndex: 0,
    });
    const deps = fakeDeps();
    const code = await rewindCmd(['--all'], deps);
    expect(code).toBe(1);
    const all = (deps.renderer.write as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0])
      .join('');
    expect(all).toContain('perm denied');
  });

  it('returns 1, reports errors, and skips journal truncation when all file reverts fail', async () => {
    rewindInstance.rewindToStart.mockResolvedValue({
      revertedFiles: [],
      errors: ['src/a.ts: permission denied'],
      toPromptIndex: 0,
    });
    const truncate = vi.fn().mockResolvedValue(0);
    storeInstance.resume.mockResolvedValue({
      writer: { truncateToCheckpoint: truncate, close: vi.fn() },
    });
    const deps = fakeDeps();
    const code = await rewindCmd(['--all', '--resume'], deps);
    expect(code).toBe(1);
    expect(truncate).not.toHaveBeenCalled();
    const all = (deps.renderer.write as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0])
      .join('');
    expect(all).toContain('src/a.ts: permission denied');
    expect(all).not.toContain('No files to revert.');
  });

  it('catches and reports thrown errors', async () => {
    rewindInstance.rewindToStart.mockRejectedValue(new Error('disk full'));
    const deps = fakeDeps();
    const code = await rewindCmd(['--all'], deps);
    expect(code).toBe(1);
    expect(deps.renderer.writeError).toHaveBeenCalledWith('disk full');
  });

  it('handles non-Error thrown values', async () => {
    rewindInstance.rewindToStart.mockRejectedValue('string error');
    const deps = fakeDeps();
    const code = await rewindCmd(['--all'], deps);
    expect(code).toBe(1);
    expect(deps.renderer.writeError).toHaveBeenCalledWith('string error');
  });
});
