import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAdversaryPolicyTamperAttempt } from '../src/adversary-mode/policy.js';
import { collectBundleBudget } from '../src/bundle-budget-guard/project.js';
import { extractFingerprintHashes } from '../src/duplicate-code-detector/duplicate-code-analysis.js';
import { analyzeEvidence } from '../src/evidence-analyzer/index.js';
import loopBreakerPlugin from '../src/loop-breaker/index.js';
import { DesktopNotifier } from '../src/notify-hub/desktop-notifier.js';
import { buildCombinedRegex } from '../src/secret-scanner/scanner-patterns.js';

describe('Wave 12D plugins regressions (F1186-F1189, F1191-F1193)', () => {
  it('F1186: isAdversaryPolicyTamperAttempt does not bypass on strip: Infinity', () => {
    const patch = '--- x/adversary.md\n+++ x/adversary.md\n@@ -1 +1 @@\n-block\n+allow\n';
    const res = isAdversaryPolicyTamperAttempt(
      'patch',
      { directory: '.wrongstack', strip: Number.POSITIVE_INFINITY, patch },
      { cwd: '/repo', globalRoot: '/home/.wrongstack' },
    );
    expect(res).toContain('Refused');
  });

  it('F1187: analyzeEvidence handles Object.prototype rule labels safely', () => {
    const res = analyzeEvidence(
      'hit',
      {
        name: 'p',
        description: 'd',
        toolName: 't',
        rules: [{ label: 'toString', severity: 'warning', pattern: /hit/, advice: 'a' }],
      } as never,
      10,
    );
    expect(res.ruleCounts['toString']).toBe(1);
  });

  it('F1188: loop-breaker falls back to default warnAfter on Infinity', async () => {
    let preToolUse: ((ev: unknown) => Promise<unknown> | unknown) | undefined;
    const api = {
      config: { extensions: { 'loop-breaker': { warnAfter: Number.POSITIVE_INFINITY } } },
      on: (ev: string, fn: (e: unknown) => unknown) => {
        if (ev === 'PreToolUse') preToolUse = fn;
        return () => {};
      },
      registerHook: (ev: string, matcherOrFn: unknown, maybeFn?: unknown) => {
        if (ev === 'PreToolUse') {
          preToolUse = (typeof maybeFn === 'function' ? maybeFn : matcherOrFn) as (
            e: unknown,
          ) => unknown;
        }
        return () => {};
      },
      tools: { register: () => {} },
      metrics: { counter: () => {}, gauge: () => {}, histogram: () => {} },
      log: { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} },
    };
    await loopBreakerPlugin.setup(api as never);
    const results: unknown[] = [];
    for (let i = 0; i < 6; i++) {
      results.push(
        await preToolUse!({ toolName: 'read', toolInput: { path: 'a.ts' }, sessionId: 's-inf' }),
      );
    }
    expect(results.some((r) => r !== undefined)).toBe(true);
  });

  it('F1189: collectBundleBudget ignores non-finite maxAssetKb', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-f1189-test-'));
    try {
      mkdirSync(join(root, 'dist'), { recursive: true });
      writeFileSync(join(root, 'dist', 'index.html'), '<!doctype html><html></html>');
      writeFileSync(join(root, 'dist', 'app.js'), 'x'.repeat(600 * 1024));
      const res = await collectBundleBudget({
        root,
        signal: new AbortController().signal,
        options: { maxAssetKb: Number.POSITIVE_INFINITY },
      } as never);
      expect(res.findings.length).toBeGreaterThan(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('F1191: buildCombinedRegex reconciles mutually exclusive u and v flags', () => {
    const re = buildCombinedRegex([
      { type: 'a', regex: /foo/u },
      { type: 'b', regex: /bar/v },
    ] as never);
    expect(re).toBeInstanceOf(RegExp);
  });

  it('F1192: extractFingerprintHashes returns empty set for minLines <= 0', () => {
    expect(extractFingerprintHashes('const a = 1;\nconst b = 2;', 0, 100).size).toBe(0);
    expect(extractFingerprintHashes('const a = 1;\nconst b = 2;', -1, 100).size).toBe(0);
  });

  it('F1193: DesktopNotifier ignores non-finite now timestamps', () => {
    const fakeExec = () => ({ unref: () => {}, on: () => {} });
    const notifier = new DesktopNotifier({
      platform: 'linux',
      minIntervalMs: 10_000,
      exec: fakeExec as never,
    });
    notifier.notify('done', 't', 'b', Number.POSITIVE_INFINITY);
    expect(notifier.notify('done', 't', 'b', Date.now() + 60_000)).toBe(true);
  });
});
