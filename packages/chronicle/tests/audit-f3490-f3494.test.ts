import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { describe, expect, it } from 'vitest';
import { wireDomainEventsToChronicle } from '../src/domain-adapter.js';
import { ChronicleSqliteJournal } from '../src/sqlite-journal.js';
import { wireToolsToChronicle } from '../src/tool-adapter.js';

describe('Round 9 chronicle audit regressions (F3490, F3491, F3494)', () => {
  it('scrubs event.metadata strings in tool.executed (F3490)', async () => {
    const events = new EventBus();
    const captured: Array<{ attributes?: Record<string, unknown> }> = [];
    const dispose = wireToolsToChronicle({
      events,
      journal: { append: async (e: unknown) => captured.push(e as never) } as never,
      context: { sessionId: 's1', agentId: 'a1' } as never,
      scrubber: { scrub: (s: string) => s.replaceAll('secret-token-12345', '[REDACTED]') } as never,
    });
    try {
      events.emit('tool.executed', {
        name: 'bash',
        ok: true,
        durationMs: 1,
        output: '',
        outputBytes: 0,
        outputTokens: 0,
        outputLines: 0,
        metadata: {
          files: ['a/secret-token-12345.ts'],
          symbols: [],
          commands: ['curl -H "Authorization: Bearer secret-token-12345" https://example.com'],
        },
      } as never);
      await Promise.resolve();
      const raw = JSON.stringify(captured[0]?.attributes?.metadata ?? {});
      expect(raw).not.toContain('secret-token-12345');
      expect(raw).toContain('[REDACTED]');
    } finally {
      dispose();
    }
  });

  it('sanitizes fileStats.patchFiles[].path in subagent.tool_executed (F3491)', async () => {
    const events = new EventBus();
    const captured: Array<{ attributes?: Record<string, unknown> }> = [];
    const dispose = wireDomainEventsToChronicle({
      events,
      journal: { append: async (e: unknown) => captured.push(e as never) } as never,
      context: { sessionId: 's1', agentId: 'a1' } as never,
    });
    try {
      const secret = 'ghp_0123456789abcdef0123456789abcdef0123';
      events.emit('subagent.tool_executed', {
        name: 'patch',
        ok: true,
        output: JSON.stringify({ applied: 1, rejected: 0 }),
        input: {
          patch: `--- a/token-${secret}/f.ts\n+++ b/token-${secret}/f.ts\n@@ -1 +1 @@\n-old\n+new\n`,
        },
      } as never);
      await Promise.resolve();
      expect(JSON.stringify(captured[0]?.attributes?.fileStats ?? {})).not.toContain(secret);
    } finally {
      dispose();
    }
  });

  it('returns empty purge result instead of RangeError on huge finite retentionDays (F3494)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3494-test-'));
    try {
      const j = new ChronicleSqliteJournal({ directory: dir });
      try {
        const res = await j.purge({ retentionDays: 1e10 });
        expect(res.deletedCount).toBe(0);
      } finally {
        j.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
