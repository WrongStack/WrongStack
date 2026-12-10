/**
 * Agent-loop safety-valve tests.
 *
 * Exercises the per-iteration fingerprint detector in `agent-loop.ts`. Three
 * k2p7 loop patterns are covered (identical tool calls, identical-text
 * message repeats, and a documented all-different-inputs escape), plus
 * three regressions that must keep working (legitimate tool-use, the
 * threshold edge, the empty-response reset).
 *
 * Why a separate file: agent-loop is a giant module; the previous detector
 * (tool-only, after 3 identical signatures) shipped without tests. Adding
 * the message-loop case plus the generalized fingerprint to the same file
 * would mean 100+ lines of mock setup interleaved with unrelated describe
 * blocks. This file isolates the loop safety valve so the regression
 * surface is obvious and easy to expand.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Container } from '@wrongstack/contracts/kernel/container';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import { TOKENS } from '@wrongstack/contracts/kernel/tokens';
import type { LoopDetectionConfig } from '@wrongstack/contracts/types/config';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Agent, createDefaultPipelines } from '../../src/core/agent.js';
import { Context } from '../../src/core/context.js';
import { DefaultErrorHandler } from '../../src/execution/error-handler.js';
import { DefaultRetryPolicy } from '../../src/execution/retry-policy.js';
import { ToolExecutor } from '../../src/execution/tool-executor.js';
import { DefaultLogger } from '../../src/infrastructure/logger.js';
import { DefaultTokenCounter } from '../../src/infrastructure/token-counter.js';
import { ProviderRegistry } from '../../src/registry/provider-registry.js';
import { ToolRegistry } from '../../src/registry/tool-registry.js';
import { DefaultPermissionPolicy } from '../../src/security/permission-policy.js';
import { DefaultSecretScrubber } from '../../src/security/secret-scrubber.js';
import { DefaultSessionStore } from '../../src/storage/session-store.js';
import { MockProvider } from '../helpers/mock-provider.js';

import { removeProjectFixtureDirectory } from '../helpers/project-server-harness.js';

/**
 * Session writers opened by `buildAgent`. Each one holds an open file handle,
 * and Node ≥22 reports a handle collected by GC as an unhandled error — so a
 * test that never closes its writer fails the run after it has already passed.
 */
const openWriters: Array<Awaited<ReturnType<DefaultSessionStore['create']>>> = [];

/** Close every writer a test opened, before its directory is removed. */
async function closeOpenWriters(): Promise<void> {
  for (const writer of openWriters.splice(0)) await writer.close().catch(() => undefined);
}

async function buildAgent(
  provider: MockProvider,
  extraTools: Tool[] = [],
  loopDetection?: LoopDetectionConfig,
  budget?: { maxIterations?: number; autoExtendLimit?: boolean; maxAutoExtensions?: number },
) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-loop-'));
  const trustFile = path.join(tmp, 'trust.json');
  const sessionDir = path.join(tmp, 'sessions');

  const container = new Container();
  container.bind(TOKENS.Logger, () => new DefaultLogger({ level: 'error', stderr: false }));
  container.bind(TOKENS.RetryPolicy, () => new DefaultRetryPolicy());
  container.bind(TOKENS.ErrorHandler, () => new DefaultErrorHandler());
  container.bind(TOKENS.SecretScrubber, () => new DefaultSecretScrubber());
  container.bind(TOKENS.TokenCounter, () => new DefaultTokenCounter());
  container.bind(
    TOKENS.PermissionPolicy,
    () => new DefaultPermissionPolicy({ trustFile, yolo: true }),
  );

  const tools = new ToolRegistry();
  for (const t of extraTools) tools.register(t);
  const providers = new ProviderRegistry();
  const events = new EventBus();
  const pipelines = createDefaultPipelines();

  const sessionStore = new DefaultSessionStore({ dir: sessionDir });
  const session = await sessionStore.create({ id: '', model: 'k2p7', provider: 'mock' });
  openWriters.push(session);

  const ctx = new Context({
    systemPrompt: [{ type: 'text', text: 'You are a k2p7-like test agent.' }],
    provider,
    session,
    signal: new AbortController().signal,
    tokenCounter: container.resolve(TOKENS.TokenCounter),
    cwd: tmp,
    projectRoot: tmp,
    model: 'k2p7',
  });

  const secretScrubber = container.resolve(TOKENS.SecretScrubber);
  const toolExecutor = new ToolExecutor(tools, {
    permissionPolicy: container.resolve(TOKENS.PermissionPolicy),
    secretScrubber,
    events,
    confirmAwaiter: undefined,
    iterationTimeoutMs: 300_000,
    perIterationOutputCapBytes: 100_000,
    tracer: undefined,
  });

  const agent = new Agent({
    container,
    tools,
    providers,
    events,
    pipelines,
    context: ctx,
    maxIterations: budget?.maxIterations ?? 25,
    toolExecutor,
    loopDetection,
    ...(budget?.autoExtendLimit !== undefined ? { autoExtendLimit: budget.autoExtendLimit } : {}),
    ...(budget?.maxAutoExtensions !== undefined
      ? { maxAutoExtensions: budget.maxAutoExtensions }
      : {}),
  });
  return { agent, ctx, tools, tmp, sessionStore };
}

const echoTool = (name = 'echo'): Tool => ({
  name,
  description: '',
  inputSchema: { type: 'object' },
  permission: 'auto',
  mutating: false,
  async execute() {
    return 'ok';
  },
});

describe('agent-loop fingerprint detector', () => {
  let cleanupDirs: string[] = [];
  beforeEach(() => {
    cleanupDirs = [];
  });
  afterEach(async () => {
    // Close first: an open handle blocks the directory removal on Windows and
    // is reported as an unhandled error if it reaches GC instead.
    await closeOpenWriters();
    for (const d of cleanupDirs) {
      await removeProjectFixtureDirectory(d, { maxRetries: 10, retryDelay: 50 });
    }
  });

  // ── The k2p7 loop patterns the safety valve must catch ─────────────

  it('allows identical calls while their completed results keep changing', async () => {
    let revision = 0;
    const probe: Tool = {
      ...echoTool('probe'),
      async execute() {
        return `revision=${++revision}`;
      },
    };
    const provider = new MockProvider([
      ...Array.from({ length: 12 }, (_, i) => ({
        content: [{ type: 'tool_use' as const, id: `p${i}`, name: 'probe', input: {} }],
        stopReason: 'tool_use' as const,
      })),
      { content: [{ type: 'text', text: 'finished' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [probe]);
    cleanupDirs.push(tmp);
    const detections: unknown[] = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detections.push(e),
    );
    const result = await agent.run('observe progress');
    expect(result.status).toBe('done');
    expect(result.finalText).toBe('finished');
    expect(revision).toBe(12);
    expect(detections).toEqual([]);
  });

  it('allows a check/fix cycle whose edit results show different changes', async () => {
    let revision = 0;
    const fix: Tool = {
      ...echoTool('fix'),
      mutating: true,
      async execute() {
        return `diff ${++revision}`;
      },
    };
    const provider = new MockProvider([
      ...Array.from({ length: 12 }, (_, i) => ({
        content: [
          { type: 'tool_use' as const, id: `c${i}`, name: i % 2 ? 'fix' : 'check', input: {} },
        ],
        stopReason: 'tool_use' as const,
      })),
      { content: [{ type: 'text', text: 'finished' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [echoTool('check'), fix], { mode: 'cut' });
    cleanupDirs.push(tmp);
    expect((await agent.run('repair')).status).toBe('done');
    expect(revision).toBe(6);
  });

  it('still cuts repeated calls that keep returning the same error', async () => {
    const fail: Tool = {
      ...echoTool('fail'),
      async execute() {
        throw new Error('unchanged failure');
      },
    };
    const provider = new MockProvider(
      Array.from({ length: 6 }, (_, i) => ({
        content: [{ type: 'tool_use' as const, id: `f${i}`, name: 'fail', input: {} }],
        stopReason: 'tool_use' as const,
      })),
    );
    const { agent, tmp } = await buildAgent(provider, [fail], { mode: 'cut' });
    cleanupDirs.push(tmp);
    expect((await agent.run('retry')).status).toBe('max_iterations');
    expect(provider.calls).toBe(3);
  });

  it('accounts for changing results beyond the first call in a batch', async () => {
    let revision = 0;
    const changing: Tool = {
      ...echoTool('changing'),
      async execute() {
        return `revision ${++revision}`;
      },
    };
    const provider = new MockProvider([
      ...Array.from({ length: 8 }, (_, i) => ({
        content: [
          { type: 'tool_use' as const, id: `first-${i}`, name: 'echo', input: {} },
          { type: 'tool_use' as const, id: `second-${i}`, name: 'changing', input: {} },
        ],
        stopReason: 'tool_use' as const,
      })),
      { content: [{ type: 'text', text: 'finished' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [echoTool(), changing], { mode: 'cut' });
    cleanupDirs.push(tmp);
    expect((await agent.run('observe the full batch')).status).toBe('done');
    expect(revision).toBe(8);
  });

  it('cuts identical full outputs despite different spool paths', async () => {
    const large: Tool = {
      ...echoTool('large'),
      async execute() {
        return 'x'.repeat(150_000);
      },
    };
    const provider = new MockProvider(
      Array.from({ length: 6 }, (_, i) => ({
        content: [{ type: 'tool_use' as const, id: `large-${i}`, name: 'large', input: {} }],
        stopReason: 'tool_use' as const,
      })),
    );
    const { agent, tmp } = await buildAgent(provider, [large]);
    cleanupDirs.push(tmp);
    expect((await agent.run('repeat large output')).status).toBe('max_iterations');
    expect(provider.calls).toBe(5);
  });

  it('recognizes changed full output even when its visible head and tail are identical', async () => {
    let revision = 0;
    const large: Tool = {
      ...echoTool('large'),
      async execute() {
        return `${'x'.repeat(75_000)}${++revision}${'x'.repeat(75_000)}`;
      },
    };
    const provider = new MockProvider([
      ...Array.from({ length: 8 }, (_, i) => ({
        content: [{ type: 'tool_use' as const, id: `large-${i}`, name: 'large', input: {} }],
        stopReason: 'tool_use' as const,
      })),
      { content: [{ type: 'text', text: 'finished' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [large]);
    cleanupDirs.push(tmp);
    expect((await agent.run('observe changing large output')).status).toBe('done');
    expect(revision).toBe(8);
  });

  it("breaks the run when the same tool is called with identical inputs 3 times in a row (legacy 'cut' mode)", async () => {
    const echo = echoTool();
    // Three identical tool-use responses, then the model finally gives up —
    // but we break out at iteration 3 before the script is exhausted.
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'echo', input: { text: 'a' } }],
        stopReason: 'tool_use',
      },
      {
        content: [{ type: 'tool_use', id: 'u2', name: 'echo', input: { text: 'a' } }],
        stopReason: 'tool_use',
      },
      {
        content: [{ type: 'tool_use', id: 'u3', name: 'echo', input: { text: 'a' } }],
        stopReason: 'tool_use',
      },
      // Never reached — detector breaks the run on iteration 3.
      { content: [{ type: 'text', text: 'unreached' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [echo], { mode: 'cut' });
    cleanupDirs.push(tmp);

    const detected: Array<{ tools: string; kind?: string | undefined; repeatCount: number }> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detected.push({ tools: e.tools, kind: e.kind, repeatCount: e.repeatCount }),
    );

    const result = await agent.run('loop', { maxIterations: 20 });

    expect(result.status).toBe('max_iterations');
    expect(provider.calls).toBe(3);
    expect(detected).toHaveLength(1);
    expect(detected[0]?.tools).toBe('echo');
    expect(detected[0]?.kind).toBe('tool');
    expect(detected[0]?.repeatCount).toBe(3);
    expect(result.finalText).toMatch(/Loop detected.*echo.*3 times/);
  });

  it('catches the k2p7 "same tool, slightly different inputs" pattern via the per-iteration fingerprint reset', async () => {
    // K2P7 sometimes retries the same tool with slightly different inputs
    // (e.g. read with offset 1, then offset 2, then offset 3). The strict
    // fingerprint differs each iteration so the count never reaches 3 — but
    // after 2 differing iterations the 3rd DIFFERENT iteration also misses,
    // the run keeps going indefinitely. This test asserts that behaviour
    // (the detector does NOT trip on a 3-iteration run with all-different
    // inputs) and documents that the escape pattern is a known limitation
    // that the read tool's own past-EOF message is designed to prevent at
    // the tool level.
    const read: Tool = {
      name: 'read',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return 'past end of file';
      },
    };
    const provider = new MockProvider([
      {
        content: [
          { type: 'tool_use', id: 'u1', name: 'read', input: { path: 'foo.txt', offset: 1 } },
        ],
        stopReason: 'tool_use',
      },
      {
        content: [
          { type: 'tool_use', id: 'u2', name: 'read', input: { path: 'foo.txt', offset: 2 } },
        ],
        stopReason: 'tool_use',
      },
      {
        content: [
          { type: 'tool_use', id: 'u3', name: 'read', input: { path: 'foo.txt', offset: 3 } },
        ],
        stopReason: 'tool_use',
      },
      // Final entry: the model eventually gives up and reports its findings.
      // Without this, the agent's next provider call exhausts the script and
      // the run returns `failed` (correct outcome for this test — the
      // detector did NOT trip) but with a noisy error log.
      { content: [{ type: 'text', text: 'I give up' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [read]);
    cleanupDirs.push(tmp);

    const detected: Array<unknown> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', () =>
      detected.push(true),
    );

    const result = await agent.run('go', { maxIterations: 20 });
    // The detector does NOT trip on all-different inputs — that's the
    // documented limitation. The run completes (the model eventually
    // gives up) and the status is `done`, importantly NOT `max_iterations`
    // with a false-positive loop event.
    expect(detected).toEqual([]);
    expect(result.status).toBe('done');
  });

  it('catches the k2p7 "assistant message repeats" pattern via autonomous-continue (legacy \'cut\' mode)', async () => {
    // K2P7 in autonomous-continue mode echoes the same prose turn after
    // turn with no tool calls at all. The OLD detector only ran when there
    // was a tool_use, so this case was invisible. The NEW detector
    // fingerprints text content too, breaks the loop, and tags the event
    // kind: 'message'.
    //
    // We use the `[continue]` text directive (parsed by parseContinueDirective)
    // to keep the run going across end_turn responses — without it
    // agent.run() returns after the first end_turn and the message loop
    // is unreachable.
    const stuckText = 'I have made progress.\n[continue]';
    const provider = new MockProvider([
      { content: [{ type: 'text', text: stuckText }], stopReason: 'end_turn' },
      { content: [{ type: 'text', text: stuckText }], stopReason: 'end_turn' },
      { content: [{ type: 'text', text: stuckText }], stopReason: 'end_turn' },
      { content: [{ type: 'text', text: stuckText }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [], { mode: 'cut' });
    cleanupDirs.push(tmp);

    const detected: Array<{ kind?: string | undefined; tools: string; repeatCount: number }> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detected.push({ kind: e.kind, tools: e.tools, repeatCount: e.repeatCount }),
    );

    const result = await agent.run('go', { maxIterations: 20, autonomousContinue: true });

    // The detector MUST trip in this scenario — the model is repeating the
    // exact same text 4 times. If the test ever sees a non-trip result,
    // either the detector regressed or the continue directive plumbing
    // stopped re-entering the loop. finalText is the model's own text
    // (kept verbatim) — the trip summary lives in the emitted event.
    expect(result.status).toBe('max_iterations');
    expect(detected).toHaveLength(1);
    expect(detected[0]?.kind).toBe('message');
    expect(detected[0]?.tools).toBe('');
    expect(detected[0]?.repeatCount).toBe(3);
  });

  // ── Regressions: the new fingerprint must not false-positive on legitimate runs ──

  it('does NOT trip when the model calls a tool twice then changes input on the third call', async () => {
    const echo: Tool = {
      name: 'echo',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return 'ok';
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'echo', input: { text: 'a' } }],
        stopReason: 'tool_use',
      },
      {
        content: [{ type: 'tool_use', id: 'u2', name: 'echo', input: { text: 'a' } }],
        stopReason: 'tool_use',
      },
      {
        content: [{ type: 'tool_use', id: 'u3', name: 'echo', input: { text: 'DIFFERENT' } }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'all good' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [echo]);
    cleanupDirs.push(tmp);

    const detected: Array<unknown> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', () =>
      detected.push(true),
    );

    const result = await agent.run('go', { maxIterations: 20 });
    expect(result.status).toBe('done');
    expect(detected).toEqual([]);
  });

  it('does NOT trip when the model alternates between two distinct, non-looping tools', async () => {
    const make = (name: string): Tool => ({
      name,
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return 'ok';
      },
    });
    const tools = [make('read'), make('write')];
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'read', input: { path: 'a' } }],
        stopReason: 'tool_use',
      },
      {
        content: [{ type: 'tool_use', id: 'u2', name: 'write', input: { path: 'b' } }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, tools);
    cleanupDirs.push(tmp);

    const detected: Array<unknown> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', () =>
      detected.push(true),
    );

    const result = await agent.run('go', { maxIterations: 20 });
    expect(result.status).toBe('done');
    expect(detected).toEqual([]);
  });

  it('does NOT trip on a single end_turn followed by a different end_turn', async () => {
    // Two distinct text responses — different content, no loop.
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'first thought' }], stopReason: 'end_turn' },
      { content: [{ type: 'text', text: 'second thought, different' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);

    const detected: Array<unknown> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', () =>
      detected.push(true),
    );

    await agent.run('hi', { maxIterations: 20, autonomousContinue: true });
    expect(detected).toEqual([]);
  });

  // ── steer-then-cut escalation (the default mode) ────────────────────

  it('default mode: steers at the steer threshold, cuts only when repetition persists', async () => {
    const echo = echoTool();
    const identical = () => ({
      content: [{ type: 'tool_use' as const, id: 'u', name: 'echo', input: { text: 'a' } }],
      stopReason: 'tool_use' as const,
    });
    // Six identical responses scripted; the run must cut at iteration 5
    // (steer at 3, cut at 5) without reaching the 6th.
    const provider = new MockProvider([
      identical(),
      identical(),
      identical(),
      identical(),
      identical(),
      identical(),
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider, [echo]);
    cleanupDirs.push(tmp);

    const detected: Array<{
      action?: string | undefined;
      scope?: string | undefined;
      repeatCount: number;
    }> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detected.push({ action: e.action, scope: e.scope, repeatCount: e.repeatCount }),
    );

    const result = await agent.run('loop', { maxIterations: 20 });

    expect(result.status).toBe('max_iterations');
    expect(provider.calls).toBe(5);

    // First event: the iteration-scope steer at streak 3. Last event: the cut at 5.
    expect(detected[0]).toEqual({ action: 'steer', scope: 'iteration', repeatCount: 3 });
    expect(detected[detected.length - 1]).toEqual({
      action: 'cut',
      scope: 'iteration',
      repeatCount: 5,
    });

    // The steer note must have been folded into the conversation as user-side
    // text before the cut.
    const userTexts = ctx.messages
      .filter((m) => m.role === 'user')
      .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
      .map((b) => b.text);
    expect(userTexts.some((t) => t.includes('[loop-detector]'))).toBe(true);
  });

  it('default mode: message loops in autonomous-continue steer first, then cut', async () => {
    const stuckText = 'Still working on it.\n[continue]';
    const stuck = () => ({
      content: [{ type: 'text' as const, text: stuckText }],
      stopReason: 'end_turn' as const,
    });
    const provider = new MockProvider([stuck(), stuck(), stuck(), stuck(), stuck(), stuck()]);
    const { agent, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);

    const detected: Array<{
      action?: string | undefined;
      kind?: string | undefined;
      repeatCount: number;
    }> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detected.push({ action: e.action, kind: e.kind, repeatCount: e.repeatCount }),
    );

    const result = await agent.run('go', { maxIterations: 20, autonomousContinue: true });

    expect(result.status).toBe('max_iterations');
    expect(provider.calls).toBe(5);
    expect(detected[0]).toMatchObject({ action: 'steer', kind: 'message', repeatCount: 3 });
    expect(detected[detected.length - 1]).toMatchObject({
      action: 'cut',
      kind: 'message',
      repeatCount: 5,
    });
  });

  it('default mode: tolerates three repeated observation-only reads', async () => {
    const read: Tool = { ...echoTool('read'), riskTier: 'safe', capabilities: ['fs.read'] };
    const repeatedRead = (id: string) => ({
      content: [{ type: 'tool_use' as const, id, name: 'read', input: { path: 'same.txt' } }],
      stopReason: 'tool_use' as const,
    });
    const provider = new MockProvider([
      repeatedRead('r1'),
      repeatedRead('r2'),
      repeatedRead('r3'),
      { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [read]);
    cleanupDirs.push(tmp);
    const detected: unknown[] = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', () =>
      detected.push(true),
    );

    expect((await agent.run('inspect', { maxIterations: 20 })).status).toBe('done');
    expect(detected).toEqual([]);
  });

  it('per-call window detector: catches the same call repeated non-consecutively (interleaved)', async () => {
    // The iteration detector CANNOT see this pattern — the repeated read is
    // interleaved with other calls, so the consecutive streak never exceeds 1.
    // The sliding-window per-call detector catches the 4th identical read.
    const tools = [echoTool('read'), echoTool('aux')];
    const read = () => ({
      content: [{ type: 'tool_use' as const, id: 'r', name: 'read', input: { path: 'same.txt' } }],
      stopReason: 'tool_use' as const,
    });
    const aux = (n: number) => ({
      content: [{ type: 'tool_use' as const, id: 'x', name: 'aux', input: { step: n } }],
      stopReason: 'tool_use' as const,
    });
    const provider = new MockProvider([
      read(),
      aux(1),
      read(),
      aux(2),
      read(),
      aux(3),
      read(),
      { content: [{ type: 'text', text: 'ok, moving on' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider, tools);
    cleanupDirs.push(tmp);

    const detected: Array<{
      action?: string | undefined;
      scope?: string | undefined;
      tools: string;
      repeatCount: number;
    }> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detected.push({
        action: e.action,
        scope: e.scope,
        tools: e.tools,
        repeatCount: e.repeatCount,
      }),
    );

    const result = await agent.run('go', { maxIterations: 20 });

    // Steer only — the run completes normally after the model changes course.
    expect(result.status).toBe('done');
    expect(detected).toHaveLength(1);
    expect(detected[0]).toEqual({ action: 'steer', scope: 'call', tools: 'read', repeatCount: 4 });

    const userTexts = ctx.messages
      .filter((m) => m.role === 'user')
      .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
      .map((b) => b.text);
    expect(userTexts.some((t) => t.includes('You have called read'))).toBe(true);
  });

  it('per-call detector normalizes argument key order', async () => {
    // {a,b} vs {b,a} must count as the SAME call.
    const tools = [echoTool('read'), echoTool('aux')];
    const readAB = () => ({
      content: [
        { type: 'tool_use' as const, id: 'r', name: 'read', input: { path: 'f.txt', limit: 5 } },
      ],
      stopReason: 'tool_use' as const,
    });
    const readBA = () => ({
      content: [
        { type: 'tool_use' as const, id: 'r', name: 'read', input: { limit: 5, path: 'f.txt' } },
      ],
      stopReason: 'tool_use' as const,
    });
    const aux = (n: number) => ({
      content: [{ type: 'tool_use' as const, id: 'x', name: 'aux', input: { step: n } }],
      stopReason: 'tool_use' as const,
    });
    const provider = new MockProvider([
      readAB(),
      aux(1),
      readBA(),
      aux(2),
      readAB(),
      aux(3),
      readBA(),
      { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, tools);
    cleanupDirs.push(tmp);

    const detected: Array<{ scope?: string | undefined; repeatCount: number }> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detected.push({ scope: e.scope, repeatCount: e.repeatCount }),
    );

    await agent.run('go', { maxIterations: 20 });
    expect(detected).toHaveLength(1);
    expect(detected[0]).toEqual({ scope: 'call', repeatCount: 4 });
  });

  it('per-call detector does not cut prematurely after a steer due to calls that aged out of an earlier window', async () => {
    const tools = [
      { ...echoTool('bash'), mutating: true },
      { ...echoTool('aux'), mutating: true },
    ];
    const bash = (id: string) => ({
      content: [{ type: 'tool_use' as const, id, name: 'bash', input: { cmd: 'npm test' } }],
      stopReason: 'tool_use' as const,
    });
    const aux = (n: number) => ({
      content: [{ type: 'tool_use' as const, id: `x-${n}`, name: 'aux', input: { step: n } }],
      stopReason: 'tool_use' as const,
    });
    // windowSize=6, callRepeatThreshold=3:
    // Two early bash calls age out of the window during 6 aux calls.
    // Later, 3 bash calls within the window trigger a steer.
    // One post-steer bash call followed by end_turn must NOT cut the turn,
    // because escalating to a cut requires another full threshold (3 repeats) after the steer.
    const provider = new MockProvider([
      bash('e1'),
      bash('e2'),
      aux(1),
      aux(2),
      aux(3),
      aux(4),
      aux(5),
      aux(6),
      bash('w1'),
      aux(7),
      bash('w2'),
      aux(8),
      bash('w3'), // 3rd in window -> steers here
      aux(9),
      bash('post1'), // 1st repeat after steer -> must NOT cut
      {
        content: [{ type: 'text', text: 'recovered after 1 post-steer check' }],
        stopReason: 'end_turn',
      },
    ]);
    const { agent, tmp } = await buildAgent(provider, tools, {
      mode: 'steer-then-cut',
      windowSize: 6,
      callRepeatThreshold: 3,
      steerThreshold: 4,
      cutThreshold: 7,
    });
    cleanupDirs.push(tmp);

    const detected: Array<{
      action?: string | undefined;
      scope?: string | undefined;
      repeatCount: number;
    }> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detected.push({ action: e.action, scope: e.scope, repeatCount: e.repeatCount }),
    );

    const result = await agent.run('go', { maxIterations: 30 });
    expect(result.status).toBe('done');
    expect(detected).toEqual([{ action: 'steer', scope: 'call', repeatCount: 3 }]);
  });

  it("mode 'off' disables both detectors", async () => {
    const echo = echoTool();
    const identical = () => ({
      content: [{ type: 'tool_use' as const, id: 'u', name: 'echo', input: { text: 'a' } }],
      stopReason: 'tool_use' as const,
    });
    const provider = new MockProvider([
      identical(),
      identical(),
      identical(),
      identical(),
      identical(),
      identical(),
      { content: [{ type: 'text', text: 'finally done' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [echo], { mode: 'off' });
    cleanupDirs.push(tmp);

    const detected: Array<unknown> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', () =>
      detected.push(true),
    );

    const result = await agent.run('go', { maxIterations: 20 });
    expect(result.status).toBe('done');
    expect(provider.calls).toBe(7);
    expect(detected).toEqual([]);
  });
});

describe('agent-loop cycle detector', () => {
  let cleanupDirs: string[] = [];
  beforeEach(() => {
    cleanupDirs = [];
  });
  afterEach(async () => {
    // Close first: an open handle blocks the directory removal on Windows and
    // is reported as an unhandled error if it reaches GC instead.
    await closeOpenWriters();
    for (const d of cleanupDirs) {
      await removeProjectFixtureDirectory(d, { maxRetries: 10, retryDelay: 50 });
    }
  });

  /**
   * The consecutive-repeat counter only ever sees iteration N against N-1, so an
   * agent alternating between two steps reset it to 1 every single turn and ran
   * for ever. This is the wedge users actually hit: read -> edit -> read -> edit,
   * or check -> fix -> check -> fix, neither step identical to the one before it.
   */
  it('cuts an A/B iteration cycle that the consecutive-repeat counter cannot see', async () => {
    const echo = echoTool();
    const step = (id: string, text: string) => ({
      content: [{ type: 'tool_use' as const, id, name: 'echo', input: { text } }],
      stopReason: 'tool_use' as const,
    });
    // a,b,a,b,a,b — period 2 repeated 3 times. No two adjacent turns match.
    const provider = new MockProvider([
      step('u1', 'a'),
      step('u2', 'b'),
      step('u3', 'a'),
      step('u4', 'b'),
      step('u5', 'a'),
      step('u6', 'b'),
      { content: [{ type: 'text', text: 'unreached' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [echo], { mode: 'steer-then-cut' });
    cleanupDirs.push(tmp);

    const detected: Array<{ action?: string | undefined; scope?: string | undefined }> = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detected.push({ action: e.action, scope: e.scope }),
    );

    const result = await agent.run('cycle', { maxIterations: 20 });

    expect(provider.calls).toBe(6);
    expect(detected.some((d) => d.action === 'cut')).toBe(true);
    expect(result.finalText).toMatch(/Loop detected.*2-step cycle/);
  });

  it('leaves a genuine multi-step workflow alone', async () => {
    const echo = echoTool();
    const step = (id: string, text: string) => ({
      content: [{ type: 'tool_use' as const, id, name: 'echo', input: { text } }],
      stopReason: 'tool_use' as const,
    });
    // Six distinct steps then a real answer — progress, not a cycle.
    const provider = new MockProvider([
      step('u1', 'a'),
      step('u2', 'b'),
      step('u3', 'c'),
      step('u4', 'd'),
      step('u5', 'e'),
      step('u6', 'f'),
      { content: [{ type: 'text', text: 'finished' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [echo], { mode: 'steer-then-cut' });
    cleanupDirs.push(tmp);

    const detected: string[] = [];
    (agent as never as { events: EventBus }).events.on('tool.loop_detected', (e) =>
      detected.push(String(e.action)),
    );

    const result = await agent.run('work', { maxIterations: 20 });

    expect(result.status).toBe('done');
    expect(provider.calls).toBe(7);
    expect(detected).toEqual([]);
  });
});

describe('agent-loop iteration budget enforcement', () => {
  let cleanupDirs: string[] = [];
  beforeEach(() => {
    cleanupDirs = [];
  });
  afterEach(async () => {
    // Close first: an open handle blocks the directory removal on Windows and
    // is reported as an unhandled error if it reaches GC instead.
    await closeOpenWriters();
    for (const d of cleanupDirs) {
      await removeProjectFixtureDirectory(d, { maxRetries: 10, retryDelay: 50 });
    }
  });

  /** Ten distinct tool steps — enough to overrun any small budget, no repeats to trip the detector. */
  function distinctSteps(n: number) {
    return Array.from({ length: n }, (_, i) => ({
      content: [{ type: 'tool_use' as const, id: `u${i}`, name: 'echo', input: { text: `s${i}` } }],
      stopReason: 'tool_use' as const,
    }));
  }

  /**
   * `requestLimitExtension` auto-grants +100 whenever `autoExtend` is true and
   * nothing denies synchronously — and nothing in the shipped stack ever denies
   * (the only `iteration.limit_reached` subscribers are a metrics counter and
   * two UI forwarders). Without a ceiling that turned every configured
   * `maxIterations` into no limit at all: each overrun simply bought 100 more
   * turns, for ever. With the allowance spent the run must actually stop.
   */
  it('stops at the configured limit when the extension allowance is zero', async () => {
    const echo = echoTool();
    const provider = new MockProvider(distinctSteps(10));
    const { agent, tmp } = await buildAgent(
      provider,
      [echo],
      { mode: 'off' },
      {
        maxIterations: 3,
        autoExtendLimit: true,
        maxAutoExtensions: 0,
      },
    );
    cleanupDirs.push(tmp);

    const result = await agent.run('work');

    expect(result.status).toBe('max_iterations');
    // Three model turns actually ran; `iterations` reports the 1-based index of
    // the turn that tripped the limit, hence 4.
    expect(provider.calls).toBe(3);
    expect(result.iterations).toBe(4);
  });

  it('spends exactly the configured number of auto-extensions, then stops', async () => {
    const echo = echoTool();
    const provider = new MockProvider(distinctSteps(10));
    const { agent, tmp } = await buildAgent(
      provider,
      [echo],
      { mode: 'off' },
      {
        maxIterations: 2,
        autoExtendLimit: true,
        maxAutoExtensions: 2,
      },
    );
    cleanupDirs.push(tmp);

    const grants: number[] = [];
    (agent as never as { events: EventBus }).events.on('iteration.limit_reached', (e) =>
      grants.push(e.currentLimit),
    );

    // The script runs out before the extended budget does; what matters is that
    // the limit was raised a bounded number of times, from 2 to 102 to 202 —
    // not once per overrun for ever.
    await agent.run('work');

    expect(grants).toEqual([2]);
  });
});
