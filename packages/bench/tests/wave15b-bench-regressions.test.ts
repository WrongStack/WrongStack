import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { reviewTranscript } from '../src/quality-review.js';
import { renderMarkdownReport } from '../src/report/markdown.js';
import { loadSubset } from '../src/suites/swebench.js';
import { extractPatchPaths } from '../src/suites/swebench-patch.js';

const tempDirs: string[] = [];
afterEach(async () => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) await fs.rm(d, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Wave 15B bench regressions (F1252-F1255)', () => {
  it('F1252: reviewTranscript does not collapse id-less tool_call_end events', () => {
    const report = reviewTranscript(
      [
        { type: 'tool_call_end', name: 'edit', ok: false },
        { type: 'tool_call_end', name: 'bash', ok: false },
      ],
      'a'.repeat(64),
    );
    expect(report.observations.toolOutcomesObserved).toBe(2);
    expect(report.findings.filter((f) => f.category === 'failed-tool-call')).toHaveLength(2);
  });

  it('F1253: extractPatchPaths strips CR from CRLF unified diffs', () => {
    const crlf = '--- a/tests/test_a.py\r\n+++ b/tests/test_a.py\r\n@@ -1 +1 @@\r\n-a\r\n+b\r\n';
    expect(extractPatchPaths(crlf).has('tests/test_a.py')).toBe(true);
  });

  it('F1254: renderMarkdownReport never emits literal NaN when passRate is non-finite', () => {
    const md = renderMarkdownReport({
      runId: 'run-1',
      suite: 'demo',
      startedAt: '2026-08-01T00:00:00.000Z',
      finishedAt: '2026-08-01T00:01:00.000Z',
      fingerprint: {
        cliVersion: '1.0.0',
        hash: 'abc123',
        maxIterations: 20,
        flags: [],
        toolNames: [],
        subsetId: 'demo',
      },
      cells: [
        {
          cell: { id: 'c1', label: 'model-a', provider: 'p', model: 'm' },
          taskCount: 2,
          gradedCount: 2,
          passedCount: 1,
          passRate: Number.NaN,
          avgCostUsd: 0.1,
          totalCostUsd: 0.2,
          avgDurationMs: 1000,
          medianDurationMs: 1000,
          p95DurationMs: 1000,
          totalInputTokens: 100,
          totalOutputTokens: 50,
          errorCount: 0,
        },
      ],
      results: [],
    } as never);
    expect(md).not.toMatch(/\bNaN\b/);
  });

  it('F1255: loadSubset rejects null JSON with descriptive validation error instead of TypeError', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'w15b-f1255-'));
    tempDirs.push(dir);
    const file = path.join(dir, 'null.json');
    await fs.writeFile(file, 'null', 'utf8');
    await expect(loadSubset(file)).rejects.toThrow(/missing an "instances" array/);
  });
});
