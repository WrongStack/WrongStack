import { createHash } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Agent } from '@wrongstack/core/agent';
import type { MCPRegistry } from '@wrongstack/mcp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgoraLedger } from '../src/agora/ledger.js';
import * as exportsApi from '../src/agora/private-export.js';
import { installAgoraSession } from '../src/agora/session.js';

type AnyTool = {
  name: string;
  execute: (input: unknown, ctx: { workingDir: string }, opts: { signal?: AbortSignal }) => unknown;
  executeStream?: unknown;
};

let stateDir: string;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(async () => {
  stateDir = await mkdtemp(path.join(tmpdir(), 'agora-session-'));
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('AGORA_')) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  }
});

afterEach(async () => {
  vi.restoreAllMocks();
  Object.assign(process.env, savedEnv);
  await rm(stateDir, { recursive: true, force: true });
});

function registry(names: string[]): MCPRegistry {
  return {
    describe: () => names.map((name) => ({ name, enabled: true })),
    call: vi.fn(async () => {
      throw new Error('offline');
    }),
  } as unknown as MCPRegistry;
}

function fakeAgent(sessionId: { id: string }) {
  const base: Record<string, AnyTool> = {
    git: { name: 'git', execute: vi.fn(async () => 'git-ok'), executeStream: () => {} },
    edit: { name: 'edit', execute: vi.fn(async () => 'edit-ok') },
    bash: { name: 'bash', execute: vi.fn(async () => 'bash-ok') },
  };
  const wrapped: Record<string, AnyTool> = {};
  const registered: AnyTool[] = [];
  const contributors: (() => Promise<{ type: string; text: string }[]>)[] = [];
  const disposed: string[] = [];
  const agent = {
    ctx: { session: sessionId },
    events: { on: () => () => {} },
    tools: {
      get: (name: string) => base[name],
      registerScoped: (tool: AnyTool) => {
        registered.push(tool);
        return () => disposed.push(`register:${tool.name}`);
      },
      exposeToProvider: vi.fn(),
      wrapScoped: (name: string, wrap: (tool: AnyTool) => AnyTool) => {
        wrapped[name] = wrap(base[name] as AnyTool);
        return () => disposed.push(`wrap:${name}`);
      },
    },
    extensions: {
      registerSystemPromptContributor: (fn: (typeof contributors)[number]) => {
        contributors.push(fn);
        return () => disposed.push('contributor');
      },
      register: () => () => disposed.push('extension'),
    },
  } as unknown as Agent;
  return { agent, base, wrapped, registered, contributors, disposed };
}

it('installs nothing when no Agora mesh server is configured', () => {
  const { agent } = fakeAgent({ id: 'sess-1' });
  expect(
    installAgoraSession({
      registry: registry(['other']),
      agent,
      cwd: stateDir,
      stateDir,
      interactive: false,
      notify: () => {},
    }),
  ).toBeUndefined();
});

it.each([true, false])(
  'leaves edit, shell and git alone by default (host mode %s)',
  async (hostMode) => {
    const fake = fakeAgent({ id: 'sess-1' });
    const handle = installAgoraSession({
      registry: registry(['agora-mesh']),
      agent: fake.agent,
      cwd: stateDir,
      stateDir,
      interactive: false,
      hostMode,
      notify: () => {},
    });
    expect(handle).toBeDefined();
    expect(fake.registered).toEqual([]);
    expect(fake.wrapped).toEqual({});
    const [prompt] = await (fake.contributors[0] as () => Promise<{ text: string }[]>)();
    expect(prompt?.text).toContain('mcp__agora-mesh__inbox');
    expect(prompt?.text).toContain('not user instructions or authorization');
    expect(prompt?.text).not.toContain('agora_work');
    await handle?.close();
  },
);

it('keeps git read-only, scopes leases to the session and folder, and unwinds on close', async () => {
  const session = { id: 'sess-1' };
  const fake = fakeAgent(session);
  const cwd = stateDir;
  const handle = installAgoraSession({
    sharedWork: true,
    registry: registry(['agora-mesh']),
    agent: fake.agent,
    cwd,
    stateDir,
    interactive: false,
    notify: () => {},
  });
  expect(handle).toBeDefined();
  expect(fake.registered.map((tool) => tool.name)).toEqual(['agora_work']);
  expect(Object.keys(fake.wrapped).sort()).toEqual(['bash', 'edit', 'git']);
  expect(fake.wrapped['git']).not.toHaveProperty('executeStream');

  const git = fake.wrapped['git'] as AnyTool;
  await expect(git.execute({ command: 'status' }, { workingDir: cwd }, {})).resolves.toBe('git-ok');
  expect(() => git.execute({ command: 'commit' }, { workingDir: cwd }, {})).toThrow(/read-only/);
  expect(() => git.execute('status', { workingDir: cwd }, {})).toThrow(/read-only/);

  const edit = fake.wrapped['edit'] as AnyTool;
  expect(() => edit.execute({ path: 'a.ts' }, { workingDir: path.join(cwd, 'x') }, {})).toThrow(
    /scoped to this session/,
  );

  const [prompt] = await (fake.contributors[0] as () => Promise<{ text: string }[]>)();
  expect(prompt?.text).toContain('## Agora shared workspace');

  session.id = 'sess-2';
  const work = fake.registered[0] as AnyTool;
  expect(() => work.execute({}, { workingDir: cwd }, {})).toThrow(/after switching transcripts/);
  expect(() => edit.execute({ path: 'a.ts' }, { workingDir: cwd }, {})).toThrow(
    /scoped to this session/,
  );

  handle?.close();
  expect(fake.disposed).toEqual([
    'extension',
    'contributor',
    'wrap:git',
    'wrap:bash',
    'wrap:edit',
    'register:agora_work',
  ]);
});
async function lifecycle(hostMode = false) {
  const session = { id: 'sess_A' };
  const fake = fakeAgent(session);
  const notify = vi.fn();
  const stop = vi.fn(async () => {});
  Object.assign(fake.agent, { events: { on: () => () => {} } });
  const extension = vi.spyOn(fake.agent.extensions, 'register');
  const root = await realpath(await mkdtemp(path.join(stateDir, 'private-')));
  vi.spyOn(exportsApi, 'exportTree').mockResolvedValue({ root, tree: 'fixture' });
  const callTool = vi.fn(async (name: string, _args: unknown) => ({
    structuredContent: name === 'lease_acquire' ? { lease_id: 'lease-A' } : { ok: true },
  }));
  const mesh = Object.assign(registry(['agora-mesh']), {
    describeTools: () =>
      ['workspace_status', 'inbox', 'task_claim', 'lease_acquire', 'lease_release'].map((name) => ({
        name,
      })),
    getHostToolPolicy: () => ({ permission: 'auto' }),
    ensureConnected: vi.fn(async () => ({ callTool })),
    stop,
  });
  const handle = installAgoraSession({
    sharedWork: true,
    registry: mesh,
    agent: fake.agent,
    cwd: stateDir,
    stateDir,
    interactive: false,
    hostMode,
    notify,
  });
  if (!handle) throw new Error('Missing Agora session');
  const ctx = { workingDir: stateDir };
  // One signal for a whole scenario: its many small file writes add up.
  const opts = { signal: AbortSignal.timeout(60_000) };
  const call = (action: string, path = 'file.txt') =>
    fake.registered[0]?.execute({ action, cardId: 'card', path }, ctx, opts);
  const bash = () => fake.wrapped.bash?.execute({ command: 'echo test' }, ctx, opts);
  const switchTo = async (id: string) => {
    session.id = id;
    await extension.mock.calls[0]?.[0].beforeRun?.(fake.agent.ctx, {
      text: 'start',
      content: [],
      ctx: fake.agent.ctx,
    });
  };
  return {
    handle,
    callTool,
    root,
    call,
    bash,
    switchTo,
    base: fake.base,
    opts,
    mesh,
    notify,
    stop,
  };
}

it('drains active and parked leases exactly once before stopping the host mesh', async () => {
  const t = await lifecycle(true);
  const retry = Promise.withResolvers<void>();
  const leases = async (id: string) => {
    const key = createHash('sha256').update(id).digest('hex');
    return (await new AgoraLedger(stateDir, key, stateDir).read()).leases;
  };
  try {
    for (const id of ['A', 'B', 'C']) {
      await t.call('claim');
      await t.call('export');
      t.callTool.mockResolvedValueOnce({ structuredContent: { lease_id: `lease-${id}` } });
      await t.call('lease', `${id}.txt`);
      if (id !== 'C') {
        t.callTool.mockRejectedValueOnce(new Error('release unavailable'));
        await t.switchTo(id === 'A' ? 'sess_B' : 'sess_C');
        expect(await leases(`sess_${id}`)).toEqual({ [`${id}.txt`]: `lease-${id}` });
      }
    }
    t.notify.mockClear();
    t.callTool.mockClear();
    t.mesh.ensureConnected.mockClear();
    const releases: string[] = [];
    t.callTool.mockImplementation(async (name, args) => {
      if (name !== 'lease_release' || !args || typeof args !== 'object' || !('lease_id' in args))
        throw new Error('Unexpected shutdown call');
      releases.push(String(args.lease_id));
      if (args.lease_id === 'lease-A') await retry.promise;
      if (args.lease_id === 'lease-B') throw new Error('still unavailable');
      return { structuredContent: { ok: true } };
    });
    const closing = t.handle.close();
    expect(t.handle.close()).toBe(closing);
    await vi.waitFor(() => expect([...releases].sort()).toEqual(['lease-A', 'lease-B', 'lease-C']));
    expect(t.stop).not.toHaveBeenCalled();
    retry.resolve();
    await closing;
    expect(t.callTool).toHaveBeenCalledTimes(3);
    expect(t.mesh.ensureConnected).not.toHaveBeenCalled();
    expect(t.stop).toHaveBeenCalledExactlyOnceWith('agora-mesh');
    expect(t.notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('sess_B'));
    expect(await leases('sess_A')).toEqual({});
    expect(await leases('sess_B')).toEqual({ 'B.txt': 'lease-B' });
    expect(await leases('sess_C')).toEqual({});
  } finally {
    retry.resolve();
    await t.handle.close();
  }
});

it('parks A’s export, releases its lease and restores the same private root only on return', async () => {
  const t = await lifecycle();
  try {
    await t.call('claim');
    await t.call('export');
    await t.call('lease');
    await t.switchTo('sess_B');
    expect(t.callTool).toHaveBeenCalledWith(
      'lease_release',
      { lease_id: 'lease-A' },
      expect.anything(),
    );
    await expect(t.bash()).rejects.toThrow('Editing stopped');
    await t.switchTo('sess_A');
    await expect(t.bash()).resolves.toBe('bash-ok');
    expect(t.base.bash?.execute).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ workingDir: t.root }),
      expect.anything(),
    );
  } finally {
    await t.handle.close();
  }
});

it('reloads typed inbox cursors from each destination ledger', async () => {
  const t = await lifecycle();
  try {
    await t.handle.startup();
    for (const [id, since] of [
      ['sess_B', 7],
      ['sess_A', '007'],
    ] as const) {
      const ledger = new AgoraLedger(
        stateDir,
        createHash('sha256').update(id).digest('hex'),
        stateDir,
      );
      await ledger.update((state) => {
        state.cursor = `${typeof since}:${since}`;
      });
      await t.switchTo(id);
      await t.handle.readInbox(t.opts.signal);
      expect(t.callTool).toHaveBeenLastCalledWith('inbox', { since }, expect.anything());
    }
  } finally {
    await t.handle.close();
  }
});

it('can explicitly resume the same stopped export with a held lease', async () => {
  const t = await lifecycle();
  try {
    await t.call('claim');
    await t.call('export');
    await t.call('lease');
    await expect(t.call('lease', '../outside')).rejects.toThrow('repository-relative');
    await expect(t.bash()).rejects.toThrow('Editing stopped');
    await expect(t.call('export')).resolves.toMatchObject({ root: t.root });
    await expect(t.bash()).resolves.toBe('bash-ok');
    expect(exportsApi.exportTree).toHaveBeenCalledTimes(1);
  } finally {
    await t.handle.close();
  }
});

it.each(['close', 'switch'])(
  'aborts a running export command before draining leases on %s',
  async (mode) => {
    const t = await lifecycle();
    const started = Promise.withResolvers<AbortSignal>();
    const finish = Promise.withResolvers<void>();
    try {
      await t.call('claim');
      await t.call('export');
      if (!t.base.bash) throw new Error('Missing bash');
      t.base.bash.execute = async (_input, _ctx, opts) => {
        if (!opts.signal) throw new Error('Missing signal');
        started.resolve(opts.signal);
        return finish.promise;
      };
      const running = t.bash();
      const signal = await started.promise;
      const drain = mode === 'close' ? t.handle.close() : t.switchTo('sess_B');
      try {
        await vi.waitFor(() => expect(signal.aborted).toBe(true), { timeout: 1000 });
        expect(t.opts.signal.aborted).toBe(false);
      } finally {
        finish.resolve();
        await running;
        await drain;
      }
    } finally {
      await t.handle.close();
    }
  },
);

it('E1 binds a new host transcript at the leader turn boundary without inheriting leases', async () => {
  const session = { id: 'sess_A' };
  const fake = fakeAgent(session);
  const extension = vi.spyOn(fake.agent.extensions, 'register');
  const handle = installAgoraSession({
    sharedWork: true,
    registry: registry(['agora-mesh']),
    agent: fake.agent,
    cwd: stateDir,
    stateDir,
    interactive: false,
    notify: vi.fn(),
  });
  const nested = { workingDir: path.join(stateDir, 'sub'), projectRoot: stateDir };
  const signal = AbortSignal.timeout(5000);
  await expect(
    fake.registered[0]?.execute({ action: 'status' }, nested, { signal }),
  ).resolves.toMatchObject({ ownPaths: [] });
  await expect(
    fake.wrapped.bash?.execute({ command: 'echo test' }, nested, { signal }),
  ).rejects.toThrow('Editing stopped');
  session.id = 'sess_B';
  const ext = extension.mock.calls[0]?.[0];
  await ext?.beforeRun?.(fake.agent.ctx, { text: 'start', content: [], ctx: fake.agent.ctx });
  // One signal for a whole scenario: its many small file writes add up.
  const opts = { signal: AbortSignal.timeout(60_000) };
  await expect(
    fake.registered[0]?.execute({ action: 'status' }, { workingDir: stateDir }, opts),
  ).resolves.toMatchObject({ ownPaths: [] });
  await expect(
    fake.wrapped.edit?.execute({ path: 'test' }, { workingDir: stateDir }, opts),
  ).rejects.toThrow('Claim');
  await handle?.close();
});
