import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createLoomAgentTools } from '../src/server/loom-agent-tools.js';
import { chatFileFor } from '../src/server/loom-chat-store.js';
import { chatStateFor } from '../src/server/loom-chat-view.js';
import { LoomHost } from '../src/server/loom-host.js';

const root = mkdtempSync(path.join(os.tmpdir(), 'loom-agent-'));
const projectRoot = path.join(root, 'test project');
const ref = 'bundled:repeat-check';
const id = '2026-12-15/agent-one';
const tools = createLoomAgentTools();
const confirm = vi.fn(async (request: { id: string }) => ({
  requestId: request.id,
  status: 'submitted' as const,
  answers: [{ questionId: 'decision', selectedOptionIds: ['yes'], usedRecommendation: false }],
}));
function call(
  name: string,
  input: Record<string, unknown>,
  session = id,
  agentId = 'leader',
  signal = new AbortController().signal,
) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error('Missing tool ' + name);
  const ctx = { projectRoot, agentId, session: { id: session }, requestUserInput: confirm };
  return tool.execute(input, ctx, { signal });
}
function field(value: unknown, key: string): string {
  if (typeof value !== 'object' || !value) throw new Error('Expected report');
  const result: unknown = Reflect.get(value, key);
  if (typeof result !== 'string') throw new Error(`Missing ${key}`);
  return result;
}

beforeAll(() => {
  vi.stubEnv('WRONGSTACK_HOME', path.join(root, 'home'));
  vi.stubEnv(
    'WRONGSTACK_LOOM_WSTACK',
    fileURLToPath(new URL('../../cli/dist/index.js', import.meta.url)),
  );
  const dir = path.join(projectRoot, '.wrongstack', 'loom', 'pipelines');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'sample.loom.yaml'),
    'loom: 1\nid: sample\nnodes:\n  task: {type: check, run: "echo example"}\n',
  );
  const user = path.join(root, 'home', 'loom', 'pipelines');
  mkdirSync(user, { recursive: true });
  writeFileSync(
    path.join(user, 'gate.loom.yaml'),
    'loom: 1\nid: gate\nnodes:\n  ask: {type: approval, message: "Continue?", options: [go, stop]}\n',
  );
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});

it('finds an exact match, shows prerequisites and refuses unreviewed changes and invalid inputs', async () => {
  expect(await call('loom_search', { query: 'repeat-check', limit: 1 })).toMatchObject({
    matches: [{ ref }],
  });
  expect(await call('loom_search', { query: 'zzzznomatch' })).toMatchObject({ matches: [] });
  const info = await call('loom_inspect', { ref });
  expect(info).toMatchObject({
    ready: true,
    inputs: { command: { required: true } },
    outputs: ['ok', 'exitCode', 'log'],
  });
  const revision = field(info, 'revision');
  await expect(call('loom_run', { ref, revision: 'old', requestId: 'old' })).rejects.toThrow(
    /revision/,
  );
  await expect(call('loom_run', { ref, revision, requestId: 'missing' })).rejects.toThrow(
    /required/,
  );
  await expect(call('loom_inspect', { ref: '../sample' })).rejects.toThrow(/library reference/);
  expect(await call('loom_inspect', { ref: 'project:sample' })).toMatchObject({
    ready: false,
    needsTrust: ['pipeline project:sample'],
  });
  await expect(
    call('loom_run', { ref: 'project:sample', revision, requestId: 'sample' }),
  ).rejects.toThrow(/review/);
  await expect(
    call('loom_run', { ref, revision, requestId: 'deny', allow: ['fs.write'] }),
  ).rejects.toThrow(/named inputs/);
  await expect(call('loom_status', {}, id, 'worker')).rejects.toThrow(/main agent/);
  await expect(call('loom_status', {}, id, 'leader', AbortSignal.abort())).rejects.toThrow();
  expect(confirm).not.toHaveBeenCalled();
});

it('asks before starting, deduplicates requests and shows failed checks even on a successful run', async () => {
  const revision = field(await call('loom_inspect', { ref }), 'revision');
  const input = {
    ref,
    revision,
    requestId: 'check-one',
    maxCostUsd: 0.5,
    maxWallMs: 60000,
    // Test the shell's own exit status: PowerShell normalizes a failed native command to 1.
    inputs: { command: 'exit 7' },
  };
  confirm.mockImplementationOnce(async (request) => ({
    requestId: request.id,
    status: 'submitted',
    answers: [],
  }));
  await expect(call('loom_run', input)).rejects.toThrow(/explicit confirmation/);
  expect(await call('loom_status', {})).toMatchObject({ runs: [] });
  await expect(call('loom_run', { ...input, maxCostUsd: 0 })).rejects.toThrow(/maxCostUsd/);
  await expect(call('loom_run', { ...input, maxWallMs: 0.5 })).rejects.toThrow(/maxWallMs/);
  const launched = await call('loom_run', input);
  const runId = field(launched, 'runId');
  expect(await call('loom_run', input)).toMatchObject({ runId, reused: true });
  await expect(
    call('loom_run', { ...input, inputs: { command: 'echo different' } }),
  ).rejects.toThrow(/different/);
  await expect(call('loom_result', { runId }, 'other')).rejects.toThrow(/conversation/);
  await expect(call('loom_status', { runId, waitMs: 30001 })).rejects.toThrow(/waitMs/);
  await expect(call('loom_status', { runId, waitMs: 100 }, 'other')).rejects.toThrow(
    /conversation/,
  );
  expect(await call('loom_status', { runId, waitMs: 30000 })).toMatchObject({
    status: 'success',
    output: { ok: false, exitCode: 7 },
    budget: { maxCostUsd: 0.5, maxWallMs: 60000 },
  });
  await vi.waitFor(
    async () =>
      expect(await call('loom_status', { runId })).toMatchObject({
        status: 'success',
        live: false,
      }),
    { timeout: 30000, interval: 250 },
  );
  expect(await call('loom_result', { runId })).toMatchObject({
    status: 'success',
    checks: [{ outcome: 'failed', exitCode: 7 }],
    output: { ok: false, exitCode: 7 },
  });
  const state = await chatStateFor(
    new LoomHost(projectRoot, () => undefined),
    id,
    'test',
    chatFileFor(projectRoot),
  );
  expect(state.runs).toContainEqual(
    expect.objectContaining({
      runId,
      status: 'success',
      startedBy: 'agent',
      maxCostUsd: 0.5,
      checks: [expect.objectContaining({ outcome: 'failed', exitCode: 7 })],
    }),
  );
  expect(JSON.stringify(state.runs)).not.toContain('check-one');
  expect(await call('loom_outcomes', { ref })).toMatchObject({
    workflows: [{ ref, revision, runs: 1, succeeded: 1, failedAttempts: 1, cleanRuns: 0 }],
  });
  expect(await call('loom_outcomes', {}, 'other')).toMatchObject({ workflows: [] });
  await expect(call('loom_propose', { ref, id: 'my-check' })).rejects.toThrow(/two/i);
}, 45000);

it('confirms and preserves a task link, but cannot reuse it for another task or conversation', async () => {
  const workRef = 'goal:b1:c1';
  const session = '2026-12-15/task-link';
  const revision = field(await call('loom_inspect', { ref }), 'revision');
  const input = { ref, revision, workRef, requestId: 'linked', inputs: { command: 'echo linked' } };
  const run = tools.find((t) => t.name === 'loom_run');
  if (!run) throw new Error('Missing loom_run');
  const messages: import('@wrongstack/contracts/types').Message[] = [
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          name: 'kanban',
          id: 'a',
          input: { action: 'get_task', boardId: 'b1', taskId: 'c1' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          name: 'kanban',
          tool_use_id: 'a',
          content: JSON.stringify({
            ok: true,
            task: {
              id: 'c1',
              status: 'ready',
              title: 'Fix failing tests',
              origin: { system: 'goal' },
            },
          }),
        },
      ],
    },
  ];
  const ctx = {
    projectRoot,
    agentId: 'leader',
    session: { id: session },
    requestUserInput: confirm,
    messages,
  };
  const options = { signal: AbortSignal.timeout(30000) };
  const before = confirm.mock.calls.length;
  await expect(call('loom_run', input, 'other')).rejects.toThrow(/workRef/);
  await expect(run.execute({ ...input, workRef: 'goal:b1:c2' }, ctx, options)).rejects.toThrow(
    /workRef/,
  );
  expect(confirm.mock.calls.length).toBe(before);
  const launched = await run.execute(input, ctx, options);
  expect(launched).toMatchObject({ workRef });
  expect(confirm.mock.calls.at(-1)?.[0]).toMatchObject({
    description: expect.stringContaining(workRef),
  });
  const runId = field(launched, 'runId');
  expect(await call('loom_run', input, session)).toMatchObject({ runId, reused: true, workRef });
  await expect(call('loom_run', { ...input, workRef: 'fleet:t1' }, session)).rejects.toThrow(
    /different/,
  );
  expect(await call('loom_status', {}, session)).toMatchObject({ runs: [{ runId, workRef }] });
  expect(await call('loom_status', { runId, waitMs: 30000 }, session)).toMatchObject({
    status: 'success',
    workRef,
  });
  expect(await call('loom_result', { runId }, session)).toMatchObject({
    workRef,
    checks: [{ outcome: 'passed' }],
  });
  await expect(call('loom_result', { runId }, 'other')).rejects.toThrow(/conversation/);
}, 45000);

it('expires or aborts a wait without changing an outstanding launch', async () => {
  const { writeChatFile, readChatFile } = await import('../src/server/loom-chat-store.js');
  const file = chatFileFor(projectRoot);
  const sessionId = '2026-12-15/pending';
  const runId = 'lr_20261215121000_abcdef';
  const content = await readChatFile(file);
  content.sessions[sessionId] = [
    {
      sessionId,
      runId,
      ref,
      requestId: 'agent/pending/example',
      createdAt: new Date().toISOString(),
    },
  ];
  await writeChatFile(file, content);
  expect(await call('loom_status', { runId, waitMs: 1 }, sessionId)).toMatchObject({
    runId,
    waitExpired: true,
  });
  const controller = new AbortController();
  const waiting = call(
    'loom_status',
    { runId, waitMs: 30000 },
    sessionId,
    'leader',
    controller.signal,
  );
  controller.abort();
  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  expect((await readChatFile(file)).sessions[sessionId]).toEqual(content.sessions[sessionId]);
});

it('the actual driver refuses a definition edited during confirmation', async () => {
  const file = path.join(root, 'home', 'loom', 'pipelines', 'changed.loom.yaml');
  const ref = 'user:changed';
  const source = 'loom: 1\nid: changed\nnodes:\n  task: {type: check, run: "echo example"}\n';
  writeFileSync(file, source);
  const revision = field(await call('loom_inspect', { ref }), 'revision');
  confirm.mockImplementationOnce(async (request) => {
    writeFileSync(file, source.replace('example', 'different'));
    return {
      requestId: request.id,
      status: 'submitted',
      answers: [{ questionId: 'decision', selectedOptionIds: ['yes'], usedRecommendation: false }],
    };
  });
  const runId = field(await call('loom_run', { ref, revision, requestId: 'edited' }), 'runId');
  await vi.waitFor(
    async () =>
      expect(await call('loom_status', { runId })).toMatchObject({ status: 'start-failed' }),
    { timeout: 30000, interval: 250 },
  );
  const host = new LoomHost(projectRoot, () => undefined);
  const { runs } = await host.parts();
  await expect(runs.readMeta(runId)).rejects.toThrow(/No run/);
}, 45000);

it('reports a waiting decision but permits cancellation, not approval', async () => {
  const ref = 'user:gate';
  const revision = field(await call('loom_inspect', { ref }), 'revision');
  const runId = field(await call('loom_run', { ref, revision, requestId: 'gate-one' }), 'runId');
  await vi.waitFor(
    async () =>
      expect(await call('loom_status', { runId })).toMatchObject({
        status: 'waiting',
        live: false,
        approval: { message: 'Continue?' },
      }),
    { timeout: 30000, interval: 250 },
  );
  expect(await call('loom_status', { runId, waitMs: 30000 })).toMatchObject({
    status: 'waiting',
    approval: { message: 'Continue?' },
  });
  await expect(call('loom_control', { runId, action: 'approve' })).rejects.toThrow(/person/);
  await expect(call('loom_control', { runId, action: 'cancel' }, 'other')).rejects.toThrow(
    /conversation/,
  );
  expect(await call('loom_control', { runId, action: 'cancel' })).toMatchObject({
    requested: 'cancel',
  });
  expect(await call('loom_status', { runId })).toMatchObject({ status: 'cancelled' });
}, 45000);

it('lets the person review a launch longer than the general tool time limit', () => {
  const waiting = tools.filter((tool) => tool.managesOwnTimeout).map((tool) => tool.name);
  expect(waiting).toEqual(tools.filter((tool) => tool.mutating).map((tool) => tool.name));
  expect(waiting).toContain('loom_run');
});
