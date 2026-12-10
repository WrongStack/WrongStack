import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Agent } from '@wrongstack/core/agent';
import type { MCPRegistry } from '@wrongstack/mcp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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

it('keeps git read-only, scopes leases to the session and folder, and unwinds on close', async () => {
  const session = { id: 'sess-1' };
  const fake = fakeAgent(session);
  const cwd = stateDir;
  const handle = installAgoraSession({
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
    'wrap:bash',
    'wrap:git',
    'wrap:edit',
    'register:agora_work',
  ]);
});
