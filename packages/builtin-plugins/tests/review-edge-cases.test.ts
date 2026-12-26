import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { mkApi } from '../../core/tests/plugin/api-fixture.js';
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
      const windows = process.platform === 'win32';
      if (windows) symlinkSync(outside, join(root, 'link'), 'junction');
      else symlinkSync(secret, join(root, 'link.txt'), 'file');
      const path = windows ? 'link/secret.txt' : 'link.txt';
      const sha256 = createHash('sha256').update('top-secret').digest('hex');
      const drift = await computeReportScopeDrift(
        { scopeManifest: { files: [{ path, status: 'modified', sha256 }] } },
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
    const { api } = mkApi();
    vi.spyOn(api, 'onEvent').mockImplementation((event) => {
      active.add(event);
      return () => active.delete(event);
    });
    const plugin = createAutoReviewPlugin();
    plugin.setup(api);
    expect(active.has('tool.started')).toBe(true);
    plugin.teardown?.(api);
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
          status: 'modified',
          content: '',
          diff: '@@ -1,3 +1,4 @@\n const sql = `select *\n+ // not a comment\n from users`;\n',
        },
      ],
      manualTrigger: false,
    });
    expect(verdict.eligible).toBe(false);
  });
});
