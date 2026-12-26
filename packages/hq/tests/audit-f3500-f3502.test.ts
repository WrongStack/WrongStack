import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HqKanbanStore } from '../src/kanban-store.js';
import { HqPendingRequestWatch } from '../src/notify-watchers.js';
import { redactHqValue } from '../src/redaction.js';

describe('Round 10 HQ audit regressions (F3500-F3502)', () => {
  it('redacts object-valued raw content keys when rawContent is false (F3500)', () => {
    const out = redactHqValue(
      { toolInput: { cmd: 'cat /etc/passwd', extra: 'private' }, prompt: { system: 'internal' } },
      { policy: { rawContent: false } },
    );
    const raw = JSON.stringify(out);
    expect(raw).not.toContain('cat /etc/passwd');
    expect(raw).not.toContain('internal');
  });

  it('sets a corrupt file aside instead of overwriting it, and goes on (F3501)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3501-test-'));
    try {
      const kdir = join(dir, 'kanban');
      mkdirSync(kdir, { recursive: true });
      const file = join(kdir, `${createHash('sha256').update('p1').digest('hex')}.json`);
      writeFileSync(file, '{"projectId":"p1","boards":[', 'utf8');
      const store = new HqKanbanStore(dir);
      const merged = await store.merge({
        projectId: 'p1',
        generatedAt: new Date().toISOString(),
        boards: [],
        tombstones: [],
      });
      await store.drain();
      expect(merged.boards).toEqual([]);
      expect(JSON.parse(readFileSync(file, 'utf8')).projectId).toBe('p1');
      const aside = readdirSync(kdir).filter((name) => name.includes('.corrupt-'));
      expect(aside).toHaveLength(1);
      expect(readFileSync(join(kdir, aside[0]!), 'utf8')).toBe('{"projectId":"p1","boards":[');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('scrubs secrets in path keys and masks set-cookie and private_key (F3502)', () => {
    const out = redactHqValue(
      {
        path: 'configs/sk-ant-api03-1234567890abcdef1234567890abcdef',
        'set-cookie': 'sid=abc',
        private_key: 'pem-data',
      },
      { policy: { paths: 'project-relative', rawContent: false } },
    );
    const raw = JSON.stringify(out);
    expect(raw).not.toContain('sk-ant-api03');
    expect(raw).not.toContain('sid=abc');
    expect(raw).not.toContain('pem-data');
  });

  it('scopes HqPendingRequestWatch dedupeKey by clientId (F3503)', async () => {
    const emitted: Array<{ dedupeKey?: string }> = [];
    const watch = new HqPendingRequestWatch({
      emit: (n: { dedupeKey?: string }) => emitted.push(n),
      stillConnected: () => true,
      delayMs: () => 0,
    });
    watch.observe(
      {
        clientId: 'c1',
        type: 'approval.requested',
        payload: { toolUseId: 'tu-1', toolName: 'bash' },
      } as never,
      { hostname: 'h1', projectName: 'p1' },
    );
    watch.observe(
      {
        clientId: 'c2',
        type: 'approval.requested',
        payload: { toolUseId: 'tu-1', toolName: 'bash' },
      } as never,
      { hostname: 'h2', projectName: 'p2' },
    );
    await new Promise((r) => setTimeout(r, 60));
    expect(emitted).toHaveLength(2);
    expect(emitted[0]?.dedupeKey).not.toBe(emitted[1]?.dedupeKey);
  });
});
