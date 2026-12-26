import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAutoReviewPlugin } from '../src/auto-review-plugin.js';
import { classifyZeroTokenReviewFastPath } from '../src/review-fast-path.js';
import { computeReportScopeDrift } from '../src/review-report-integration.js';

describe('builtin-plugins edge cases', () => {
  it('does not read or hash symlinks escaping workspace in computeReportScopeDrift', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-f3569-root-'));
    const outside = mkdtempSync(join(tmpdir(), 'ws-f3569-out-'));
    try {
      const secret = join(outside, 'secret.txt');
      writeFileSync(secret, 'top-secret', 'utf8');
      symlinkSync(secret, join(root, 'link.txt'), 'file');
      const sha256 = createHash('sha256').update('top-secret').digest('hex');
      const drift = await computeReportScopeDrift(
        { scopeManifest: { files: [{ path: 'link.txt', status: 'modified', sha256 }] } } as never,
        root,
      );
      expect(drift).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('disposes tool-call ownership event listeners in createAutoReviewPlugin.teardown', () => {
    const active = new Set<string>();
    const api = {
      config: {},
      events: { emit() {}, on: () => () => {} },
      onEvent(event: string) {
        active.add(event);
        return () => active.delete(event);
      },
      onPattern: () => () => {},
      registerHook: () => () => {},
      onConfigChange: () => () => {},
      registerCommand: () => () => {},
      slashCommands: { register: () => {}, unregister: () => {} },
      tools: { register: () => {}, unregister: () => {} },
      emitCustom: () => {},
      log: { info() {}, warn() {}, error() {}, debug() {} },
    };
    const plugin = createAutoReviewPlugin();
    plugin.setup(api as never);
    expect(active.has('tool.started')).toBe(true);
    plugin.teardown?.(api as never);
    expect(active.has('tool.started')).toBe(false);
    expect(active.has('tool.completed')).toBe(false);
    expect(active.has('tool.failed')).toBe(false);
    expect(active.has('subagent.tool_started')).toBe(false);
    expect(active.has('subagent.tool_executed')).toBe(false);
  });

  it('does not skip LLM review when diff hunk contains template literals', () => {
    const verdict = classifyZeroTokenReviewFastPath({
      files: [
        {
          path: 'src/query.ts',
          diff: '@@ -1,3 +1,4 @@\n const sql = `select *\n+ // not a comment\n from users`;\n',
        },
      ],
      manualTrigger: false,
    } as never);
    expect(verdict.eligible).toBe(false);
  });
});
