/**
 * Focused verification that the WrongTrace hooks are wired into the REAL
 * executor path — i.e. that HookRunner.preToolUse (the same call the
 * ToolExecutor makes before dispatching a tool) consults the registered
 * gate hooks and denies/allows/releases accordingly.
 *
 * Runs against a local daemon fixture, including an explicit offline case.
 * Uses the REAL HookRegistry + HookRunner from @wrongstack/core, so this
 * proves the wiring contract without depending on the operator's daemon.
 */

import { resolve } from 'node:path';
import { HookRegistry, HookRunner } from '@wrongstack/core/hooks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startStubDaemon } from '../../wrongtrace/test-fixtures/daemon.js';
import { getWrongTrace, resetWrongTraceGate } from '../src/wiring/wrongtrace-gate.js';
import {
  createWrongTraceHookPair,
  type WrongTraceGateDecisionEvent,
} from '../src/wiring/wrongtrace-hooks.js';

const PROBE = `__hook_probe_${Date.now()}__`;
// The hooks lock the file in the session's directory, not the relative name
// (a machine-wide daemon would otherwise share one lock across projects).
const PROBE_KEY = resolve(PROBE);
// The daemon lists an absolute path in its own canonical spelling (on Windows
// `d:/codebox/...`), so compare spellings, not strings.
const canonicalLockPath = (p: string) => p.replace(/\\/g, '/').toLowerCase();
const sameLockPath = (a: string, b: string) => canonicalLockPath(a) === canonicalLockPath(b);
const SESSION = 'hook-focused-test';

function buildRunner(emit?: (event: WrongTraceGateDecisionEvent) => void): HookRunner {
  // Mirrors the registration in lifecycle-plugins.ts: same event, same
  // matcher string, same owner, and the same per-runner PAIR factory (not
  // the legacy standalone factories). If the production wiring drifts, this
  // test still exercises the exact registration contract it must satisfy.
  // The optional emit callback mirrors production wiring too — lifecycle-plugins
  // forwards gate events onto the EventBus as `wrongtrace.gate.decision`.
  const hooks = createWrongTraceHookPair(() => SESSION, emit ? { emit } : undefined);
  const registry = new HookRegistry();
  registry.registerInProcess(
    'PreToolUse',
    'edit|write|replace|patch|codebase-ast-replace',
    hooks.preToolUse,
    'wrongtrace-gate',
  );
  registry.registerInProcess(
    'PostToolUse',
    'edit|write|replace|patch|codebase-ast-replace',
    hooks.postToolUse,
    'wrongtrace-gate',
  );
  return new HookRunner({ registry, logger: undefined, sessionId: () => SESSION });
}

let previousUrl: string | undefined;
let stub: Awaited<ReturnType<typeof startStubDaemon>>;
const FRAGILE_PATH = `${PROBE}-fragile.ts`;
beforeEach(async () => {
  previousUrl = process.env.WRONGTRACE_URL;
  stub = await startStubDaemon(resolve(FRAGILE_PATH));
  process.env.WRONGTRACE_URL = stub.url;
  resetWrongTraceGate();
  expect((await getWrongTrace()).isAvailable).toBe(true);
});
afterEach(async () => {
  if (previousUrl === undefined) delete process.env.WRONGTRACE_URL;
  else process.env.WRONGTRACE_URL = previousUrl;
  resetWrongTraceGate();
  await stub.close();
});

describe('WrongTrace hooks on the real HookRunner (executor path)', () => {
  it('preToolUse denies an edit when another owner holds the lock', async () => {
    const wt = await getWrongTrace();
    const runner = buildRunner();
    const env = { cwd: process.cwd() };

    await wt.lockFile(PROBE_KEY, 'held by peer', { owner: 'peer-agent', ttlSeconds: 60 });
    try {
      const r = await runner.preToolUse('edit', { path: PROBE }, env, { mutating: true });
      expect(r.block).toBe(true);
      expect(r.reason).toContain('peer-agent');
      expect(r.reason).toContain('WrongTrace lock');
    } finally {
      await wt.unlockFile(PROBE_KEY);
    }
  });

  it('preToolUse allows an unlocked edit, claims the lock, postToolUse releases it', async () => {
    const wt = await getWrongTrace();
    const runner = buildRunner();
    const env = { cwd: process.cwd() };

    const pre = await runner.preToolUse('edit', { path: PROBE }, env, { mutating: true });
    expect(pre.block).toBeFalsy();

    const held = (await wt.listLocks()).find((l) => sameLockPath(l.path, PROBE_KEY));
    expect(held?.owner).toBe(`wrongstack:${SESSION}`);

    await runner.postToolUse('edit', { path: PROBE }, { content: '', isError: false }, env);
    const after = (await wt.listLocks()).filter((l) => sameLockPath(l.path, PROBE_KEY));
    expect(after).toHaveLength(0);
  });

  it('non-edit tools and path-less inputs pass through untouched', async () => {
    const runner = buildRunner();
    const env = { cwd: process.cwd() };

    const grep = await runner.preToolUse('grep', { pattern: 'x' }, env, { mutating: false });
    expect(grep.block).toBeFalsy();

    const noPath = await runner.preToolUse('edit', { content: 'x' }, env, { mutating: true });
    expect(noPath.block).toBeFalsy();
  });

  it('emits typed gate-decision events (deny / lock-acquired / lock-released)', async () => {
    const wt = await getWrongTrace();
    const emitted: WrongTraceGateDecisionEvent[] = [];
    const runner = buildRunner((event) => emitted.push(event));
    const env = { cwd: process.cwd() };

    // Foreign lock → deny event with the owner in the reason.
    await wt.lockFile(PROBE_KEY, 'held by peer', { owner: 'peer-agent', ttlSeconds: 60 });
    try {
      await runner.preToolUse('edit', { path: PROBE }, env, { mutating: true });
      const deny = emitted.find((e) => e.kind === 'deny');
      expect(deny).toBeDefined();
      expect(deny?.path).toBe(PROBE_KEY);
      expect(deny?.kind === 'deny' ? deny.reason : '').toContain('peer-agent');
    } finally {
      await wt.unlockFile(PROBE_KEY);
    }

    // Unlocked edit → lock-acquired on claim, lock-released on postToolUse.
    emitted.length = 0;
    await runner.preToolUse('edit', { path: PROBE }, env, { mutating: true });
    expect(emitted.some((e) => e.kind === 'lock-acquired')).toBe(true);
    await runner.postToolUse('edit', { path: PROBE }, { content: '', isError: false }, env);
    expect(emitted.some((e) => e.kind === 'lock-released')).toBe(true);
    const after = (await wt.listLocks()).filter((l) => sameLockPath(l.path, PROBE_KEY));
    expect(after).toHaveLength(0);
  });

  it('fragile files allow with a surgical-edit nudge in additionalContext', async () => {
    const emitted: WrongTraceGateDecisionEvent[] = [];
    const runner = buildRunner((event) => emitted.push(event));
    const env = { cwd: process.cwd() };
    const r = await runner.preToolUse('edit', { path: FRAGILE_PATH }, env, { mutating: true });
    expect(r.block).toBeFalsy();
    expect(r.additionalContext).toContain('fragile');
    expect(stub.lockOwners()).toEqual([
      { path: resolve(FRAGILE_PATH), owner: `wrongstack:${SESSION}` },
    ]);
    await runner.postToolUse('edit', { path: FRAGILE_PATH }, { content: '', isError: false }, env);
    expect(stub.lockOwners()).toHaveLength(0);
    expect(emitted.some((e) => e.kind === 'allow-fragile')).toBe(true);
    expect(emitted.some((e) => e.kind === 'lock-acquired')).toBe(true);
    expect(emitted.some((e) => e.kind === 'lock-released')).toBe(true);
  });

  it('allows an edit without gate events or lock claims when its daemon is offline', async () => {
    stub.setAvailable(false);
    resetWrongTraceGate();
    expect((await getWrongTrace()).isAvailable).toBe(false);
    const emitted: WrongTraceGateDecisionEvent[] = [];
    const runner = buildRunner((event) => emitted.push(event));
    const env = { cwd: process.cwd() };
    expect(
      (await runner.preToolUse('edit', { path: PROBE }, env, { mutating: true })).block,
    ).toBeFalsy();
    await runner.postToolUse('edit', { path: PROBE }, { content: '', isError: false }, env);
    expect(emitted).toHaveLength(0);
    expect(stub.lockOwners()).toHaveLength(0);
  });
});
