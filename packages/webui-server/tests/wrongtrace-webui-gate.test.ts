/**
 * Standalone-WebUI gate wiring contract test.
 *
 * Mirrors packages/cli/tests/wrongtrace-hooks.executor.test.ts: registers
 * the shared @wrongstack/wrongtrace hook factories on a REAL core
 * HookRegistry/HookRunner (the exact classes backend-services.ts hands to
 * its ToolExecutor) and asserts deny/allow/claim/release against a private
 * daemon fixture. Set WRONGTRACE_WEBUI_LIVE=1 to run those assertions against
 * a real daemon instead.
 */

import { resolve } from 'node:path';
import { HookRegistry, HookRunner } from '@wrongstack/core/hooks';
import {
  createWrongTraceHookPair,
  getWrongTrace,
  resetWrongTraceGate,
} from '@wrongstack/wrongtrace';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startStubDaemon } from '../../wrongtrace/test-fixtures/daemon.js';

const PROBE = `__webui_gate_probe_${Date.now()}__`;
// The hooks lock the file in the session's directory, not the relative name
// (a machine-wide daemon would otherwise share one lock across projects).
const PROBE_KEY = resolve(PROBE);
// The daemon lists an absolute path in its own canonical spelling (on Windows
// `d:/codebox/...`), so compare spellings, not strings.
const canonicalLockPath = (p: string) => p.replace(/\\/g, '/').toLowerCase();
const sameLockPath = (a: string, b: string) => canonicalLockPath(a) === canonicalLockPath(b);
const SESSION = 'webui-gate-focused-test';

const live = process.env['WRONGTRACE_WEBUI_LIVE'] === '1';
const daemonAvailable = !live || (await getWrongTrace()).isAvailable;
if (!daemonAvailable) {
  console.warn(
    '[wrongtrace-webui-gate] daemon offline — live lock assertions are SKIPPED, not verified',
  );
}

function buildWebuiStyleRunner(): HookRunner {
  // Mirrors backend-services.ts registration: same events, matcher, owner,
  // and the same per-runner PAIR factory (not the legacy standalone
  // factories).
  const hooks = createWrongTraceHookPair(() => SESSION);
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
  return new HookRunner({ registry, sessionId: () => SESSION, allowNonPolicy: true });
}

let daemon: Awaited<ReturnType<typeof startStubDaemon>> | undefined;
beforeEach(async () => {
  if (!live) {
    daemon = await startStubDaemon();
    vi.stubEnv('WRONGTRACE_URL', daemon.url);
    resetWrongTraceGate();
  }
  expect((await getWrongTrace()).isAvailable).toBe(true);
});

afterEach(async () => {
  resetWrongTraceGate();
  vi.unstubAllEnvs();
  await daemon?.close();
  daemon = undefined;
});

describe.skipIf(!daemonAvailable)('Standalone WebUI WrongTrace executor path', () => {
  it('denies an edit while another owner holds the lock', async () => {
    const wt = await getWrongTrace();
    const runner = buildWebuiStyleRunner();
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

  it('allows an unlocked edit, claims the lock, releases it post-tool', async () => {
    const wt = await getWrongTrace();
    const runner = buildWebuiStyleRunner();
    const env = { cwd: process.cwd() };

    const pre = await runner.preToolUse('edit', { path: PROBE }, env, { mutating: true });
    try {
      expect(pre.block).toBeFalsy();

      const locks = await wt.listLocks();
      const held = locks.find((l) => sameLockPath(l.path, PROBE_KEY));
      // The lock must actually be claimed; `if (held)` let a missing claim pass.
      expect(held?.owner).toBe(`wrongstack:${SESSION}`);
    } finally {
      // preToolUse has already claimed the lock with the hooks' default 900s
      // TTL, so a failing assertion above used to strand it on the daemon
      // where it would deny a real edit to PROBE. postToolUse is the
      // production release path — run it unconditionally.
      await runner.postToolUse('edit', { path: PROBE }, { content: '', isError: false }, env);
    }

    const after = (await wt.listLocks()).filter((l) => sameLockPath(l.path, PROBE_KEY));
    expect(after).toHaveLength(0);
  });
});
