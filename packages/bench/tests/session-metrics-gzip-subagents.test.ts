import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { describe, expect, it } from 'vitest';
import { readSessionLogEvents, readTokenMetrics, readToolMetrics } from '../src/session-metrics.js';

describe('session-metrics archived .jsonl.gz leader and subagent transcripts (F3171)', () => {
  it('gunzips archived leader and subagent .jsonl.gz transcripts and aggregates token/tool metrics', async () => {
    const base = mkdtempSync(join(tmpdir(), 'bench-gzip-metrics-'));
    const homeDir = join(base, 'home');
    const workdir = join(base, 'work');
    mkdirSync(homeDir, { recursive: true });
    mkdirSync(workdir, { recursive: true });

    try {
      const sessionsDir = resolveWstackPaths({
        projectRoot: workdir,
        globalRoot: homeDir,
      }).projectSessions;
      mkdirSync(sessionsDir, { recursive: true });

      const leaderEvents = `${[
        JSON.stringify({ type: 'tool_call_end', name: 'edit' }),
        JSON.stringify({ type: 'llm_response', usage: { input: 100, output: 50 } }),
      ].join('\n')}\n`;
      writeFileSync(
        join(sessionsDir, 'sess_archived.jsonl.gz'),
        gzipSync(Buffer.from(leaderEvents, 'utf8')),
      );

      const subDir = join(sessionsDir, 'sess_archived', 'subagents');
      mkdirSync(subDir, { recursive: true });
      writeFileSync(
        join(subDir, 'sub1.jsonl.gz'),
        gzipSync(
          Buffer.from(
            `${JSON.stringify({ type: 'llm_response', usage: { input: 20, output: 10 } })}\n`,
            'utf8',
          ),
        ),
      );

      const events = await readSessionLogEvents({ homeDir, workdir });
      expect(events).toHaveLength(2);

      const tools = await readToolMetrics({ homeDir, workdir });
      expect(tools.totalCalls).toBe(1);
      expect(tools.editCalls).toBe(1);

      const tokens = await readTokenMetrics({ homeDir, workdir });
      expect(tokens.total).toBe(180);
      expect(tokens.subagentTotal).toBe(30);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
