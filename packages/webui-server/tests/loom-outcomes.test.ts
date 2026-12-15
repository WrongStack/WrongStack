import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { chatScope, type LoomEvent, type RunMeta, RunStore } from '@wrongstack/loom';
import { createSqliteMemoryPort, getSageService } from '@wrongstack/sage';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLoomAgentTools } from '../src/server/loom-agent-tools.js';
import {
  chatFileFor,
  type LoomChatRunRecord,
  writeChatFile,
} from '../src/server/loom-chat-store.js';
import { LoomHost } from '../src/server/loom-host.js';

const sessionId = '2026-12-15/review';
const ref = 'bundled:repeat-check';
const command = 'bun run lint';
const signal = new AbortController().signal;
let root: string;
let projectRoot: string;
let parts: Awaited<ReturnType<LoomHost['parts']>>;
let records: LoomChatRunRecord[];
const confirm = vi.fn(async ({ id }: { id: string }) => ({
  requestId: id,
  status: 'submitted' as const,
  answers: [{ questionId: 'decision', selectedOptionIds: ['yes'], usedRecommendation: false }],
}));
function manifest(lint = 'echo PRIVATE_BODY') {
  writeFileSync(
    join(projectRoot, 'package.json'),
    JSON.stringify({ packageManager: 'bun@1.4.5', scripts: { test: 'echo test', lint } }),
  );
}
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'loom-outcomes-'));
  projectRoot = join(root, 'project ü');
  mkdirSync(projectRoot);
  vi.stubEnv('WRONGSTACK_HOME', join(root, 'home'));
  vi.stubEnv('WRONGSTACK_LOOM_NODE', undefined);
  parts = await new LoomHost(projectRoot, () => {}).parts();
  manifest();
  records = [];
  confirm.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});

function call(
  name: string,
  input: Record<string, unknown>,
  tools = createLoomAgentTools(),
  session = sessionId,
  agentId = 'leader',
) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`Missing ${name}`);
  return tool.execute(
    input,
    { projectRoot, agentId, session: { id: session }, requestUserInput: confirm },
    { signal },
  );
}
async function recordRun(
  attempts: (number | 'skip')[] = [0],
  override: Partial<RunMeta> = {},
  cmd = command,
) {
  const { item } = await parts.library.loadPipeline(ref);
  const runId = RunStore.newRunId();
  const at = '2026-12-15T12:00:00Z';
  const meta: RunMeta = {
    runId,
    pipelineId: item.ref.id,
    pipelineRef: item.ref,
    revision: item.hash,
    pipelineText: item.text,
    tier: 'bundled',
    projectRoot,
    inputs: { command: cmd },
    trigger: { kind: 'manual', detail: chatScope(sessionId) },
    status: 'success',
    createdAt: at,
    updatedAt: '2026-12-15T12:00:02Z',
    totals: { costUsd: 0.25, nodeRuns: attempts.length },
    ...override,
  };
  await parts.runs.create(meta);
  const events: LoomEvent[] = [{ type: 'run.started', seq: 1, at, inputs: meta.inputs }];
  for (const [index, code] of attempts.entries()) {
    const attempt = index + 1;
    events.push({ type: 'node.started', seq: events.length + 1, at, node: 'exec', attempt });
    const result = {
      ok: code === 0 || code === 'skip',
      attempt,
      startedAt: at,
      finishedAt: at,
      output: {
        exitCode: code === 'skip' ? 0 : code,
        command: cmd,
        log: 'PRIVATE_LOG',
        timedOut: false,
      },
    };
    events.push({
      seq: events.length + 1,
      at,
      node: 'exec',
      result,
      ...(code === 'skip'
        ? { type: 'run.skipped' as const, by: 'user' }
        : { type: 'node.finished' as const }),
    });
  }
  if (meta.status === 'success' || meta.status === 'failure' || meta.status === 'cancelled')
    events.push({ type: 'run.finished', seq: events.length + 1, at, status: meta.status });
  for (const event of events) await parts.runs.append(runId, event);
  const checkManifestHash = createHash('sha256')
    .update(readFileSync(join(projectRoot, 'package.json')))
    .digest('hex');
  records.push({
    ref,
    runId,
    createdAt: at,
    sessionId,
    checkManifestHash,
    requestId: `agent/${runId}/receipt`,
  });
  await writeChatFile(chatFileFor(projectRoot), { sessions: { [sessionId]: records } });
  return runId;
}

it('separates all attempts, not just the visible tail, and excludes foreign, duplicate and child runs', async () => {
  await recordRun([1, ...Array<number>(20).fill(0)]);
  await recordRun(['skip']);
  await recordRun([]);
  await recordRun([0], { status: 'failure' });
  await recordRun([0], { trigger: { kind: 'manual', detail: chatScope('other') } });
  await recordRun([0], { parent: { runId: 'other', node: 'child', index: 0, attempt: 1 } });
  records.push(...records.slice(0, 1));
  await recordRun();
  const report = await call('loom_outcomes', {});
  expect(report).toMatchObject({
    workflows: [
      {
        ref,
        runs: 5,
        succeeded: 4,
        failed: 1,
        cleanRuns: 1,
        failedAttempts: 1,
        skippedAttempts: 1,
        recoveredRuns: 1,
        noChecks: 1,
        recordedCostUsd: 1.25,
        meanElapsedMs: 2000,
      },
    ],
  });
  expect(JSON.stringify(report)).not.toMatch(/PRIVATE|bun run|lr_/);
  await expect(call('loom_outcomes', {}, undefined, sessionId, 'worker')).rejects.toThrow(
    /main agent/,
  );
  await expect(call('loom_propose', { ref, id: 'gate' })).rejects.toThrow(/two/i);
});

it('generates only a validated, manual, approval-gated project check draft', async () => {
  await recordRun();
  await recordRun();
  await recordRun([0], {}, 'echo PRIVATE_INPUT');
  const result = await call('loom_propose', { ref, id: 'parser-gate' });
  expect(result).toMatchObject({ saved: false, commands: [command] });
  if (
    !result ||
    typeof result !== 'object' ||
    !('draft' in result) ||
    typeof result.draft !== 'string'
  )
    throw new Error('No draft');
  const { pipeline, issues } = parts.library.parsePipelineText(result.draft, 'parser-gate');
  expect(parts.L.hasErrors(issues)).toBe(false);
  expect(pipeline.nodes[pipeline.entry]?.type).toBe('approval');
  expect(pipeline.edges.some((edge) => edge.to === 'end.failure')).toBe(true);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|lr_/);
  expect(existsSync(join(projectRoot, '.wrongstack', 'loom'))).toBe(false);
  expect(confirm).not.toHaveBeenCalled();
  await expect(call('loom_propose', { ref, id: '../parser' })).rejects.toThrow(/id/i);
  await expect(call('loom_propose', { ref, id: 'repeat-check' })).rejects.toThrow(/already/i);
});

it.each([
  ['stop', 0, 'failure', 0],
  ['run', 7, 'failure', 1],
  ['run', 0, 'success', 1],
] as const)(
  'drives the proposed workflow: decision %s, exit %i → %s',
  async (choice, exitCode, status, calls) => {
    await recordRun();
    await recordRun();
    const proposal = await call('loom_propose', { ref, id: 'local-gate' });
    if (
      !proposal ||
      typeof proposal !== 'object' ||
      !('draft' in proposal) ||
      typeof proposal.draft !== 'string'
    )
      throw new Error('Missing workflow');
    const run = vi.fn(async () => ({ exitCode, timedOut: false, cancelled: false, log: '' }));
    const engine = new parts.L.LoomEngine({
      projectRoot,
      stateRoot: join(root, 'state'),
      ownerId: 'test',
      library: parts.library,
      runs: parts.runs,
      ports: {
        shell: { run },
        agent: {
          run: async () => {
            throw new Error('No agent expected');
          },
          collect: async () => null,
          sessionIdFrom: async () => undefined,
        },
        process: { isAlive: () => false, kill: async () => undefined },
        treeFingerprint: async () => '',
      },
    });
    const pending = await engine.start(
      { pipeline: { text: proposal.draft, label: 'local-gate' }, inputs: {} },
      signal,
    );
    expect(pending.status).toBe('waiting');
    expect(run).not.toHaveBeenCalled();
    await engine.resolveApproval(pending.runId, choice, 'tester');
    expect((await engine.drive(pending.runId, signal)).status).toBe(status);
    expect(run).toHaveBeenCalledTimes(calls);
    if (calls)
      expect(run).toHaveBeenCalledWith(expect.objectContaining({ command, cwd: projectRoot }));
  },
);

it('rejects mismatched pipeline snapshots and never counts a single run twice toward a draft', async () => {
  const { item } = await parts.library.loadPipeline(ref);
  await recordRun();
  records.push(...records);
  await recordRun([0], { pipelineText: item.text + '\n# changed' });
  expect(await call('loom_outcomes', { ref })).toMatchObject({
    unavailable: 1,
    workflows: [{ runs: 1, cleanRuns: 1 }],
  });
  await expect(call('loom_propose', { ref, id: 'local-gate' })).rejects.toThrow(/two/i);
});

it('requires explicit consent and rechecks evidence before storing one project hint in real SAGE', async () => {
  const store = createSqliteMemoryPort({ projectRoot });
  await store.initialize();
  try {
    const sage = getSageService(store);
    if (!sage) throw new Error('Missing SAGE');
    const projectDir = resolveWstackPaths({ projectRoot }).projectDir;
    const tools = createLoomAgentTools(undefined, { sage, projectDir });
    const runId = await recordRun();
    for (const disabledTools of [['remember'], ['memory_search']]) {
      const disabled = createLoomAgentTools(undefined, { sage, projectDir, disabledTools });
      expect(disabled.some((t) => t.name === 'loom_remember_check')).toBe(false);
    }
    const elsewhere = createLoomAgentTools(undefined, {
      sage,
      projectDir: join(root, 'elsewhere'),
    });
    await expect(call('loom_remember_check', { runId }, elsewhere)).rejects.toThrow(/unavailable/);
    expect(confirm).not.toHaveBeenCalled();
    const save = () => call('loom_remember_check', { runId }, tools);
    await expect(
      call('loom_remember_check', { runId: await recordRun([7]) }, tools),
    ).rejects.toThrow(/clean/i);
    await expect(call('loom_remember_check', { runId }, tools, 'other')).rejects.toThrow(
      /conversation/i,
    );
    confirm.mockImplementationOnce(async ({ id }) => ({
      requestId: id,
      status: 'submitted',
      answers: [],
    }));
    await expect(save()).rejects.toThrow(/confirmation/);
    expect(await sage.searchSage('Loom')).toHaveLength(0);
    expect(await save()).toMatchObject({ saved: true, command });
    expect(await save()).toMatchObject({ reused: true });
    const memories = await sage.searchSage('Loom');
    expect(memories).toHaveLength(1);
    expect(JSON.stringify(memories)).not.toMatch(/PRIVATE|lr_|2026-12-15\/review/);
    expect(await call('loom_inspect', { ref }, tools, 'later')).toMatchObject({
      verification: { recommended: { command } },
    });
    manifest('echo changed');
    expect(await call('loom_inspect', { ref }, tools)).not.toHaveProperty(
      'verification.recommended',
    );
    await expect(save()).rejects.toThrow(/changed/);
    const next = await recordRun();
    confirm.mockImplementationOnce(async ({ id }) => {
      manifest('echo changed again');
      return {
        requestId: id,
        status: 'submitted',
        answers: [
          { questionId: 'decision', selectedOptionIds: ['yes'], usedRecommendation: false },
        ],
      };
    });
    await expect(call('loom_remember_check', { runId: next }, tools)).rejects.toThrow(/changed/i);
    expect(await sage.searchSage('Loom')).toHaveLength(1);
  } finally {
    await store.dispose();
  }
});
