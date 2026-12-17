import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Logger } from '@wrongstack/contracts/types';
import { DefaultSecretScrubber } from '@wrongstack/core/security';
import { ToolAuditLog } from '@wrongstack/core/storage';
import { sessionScopedPath } from '@wrongstack/core/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wireToolAuditLog } from '../src/tool-audit.js';

const SESSION = 'sess_01JTOOLAUDITWIRING0000000';
const SECRET = 'sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789AbCdEfGhIjKl';

let dir: string;
let disposers: Array<{ dispose(): void }>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wstack-tool-audit-'));
  disposers = [];
});

afterEach(() => {
  for (const wiring of disposers) wiring.dispose();
  rmSync(dir, { recursive: true, force: true });
});

function logger(): Logger & { warn: ReturnType<typeof vi.fn> } {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;
}

function wire(
  overrides: Partial<Parameters<typeof wireToolAuditLog>[0]> & { enabled?: boolean } = {},
) {
  const events = new EventBus();
  const log = overrides.logger ?? logger();
  const config = { session: { toolAudit: overrides.enabled ?? true } };
  disposers.push(
    wireToolAuditLog({
      events,
      sessionsDir: dir,
      getConfig: () => config,
      scrubber: 'scrubber' in overrides ? overrides.scrubber : new DefaultSecretScrubber(),
      logger: log,
      ...(overrides.createLog ? { createLog: overrides.createLog } : {}),
    }),
  );
  return { events, log, config };
}

function executed(events: EventBus, overrides: Record<string, unknown> = {}): void {
  events.emit('tool.executed', {
    sessionId: SESSION,
    id: 'toolu_1',
    name: 'bash',
    durationMs: 3,
    ok: true,
    input: { command: `curl -H "x-api-key: ${SECRET}" https://example.test` },
    output: `key was ${SECRET}`,
    ...overrides,
  } as never);
}

/** Records are queued behind a lazily created store; wait for the sidecar's lines. */
async function entries(count: number) {
  const store = new ToolAuditLog({ dir });
  await vi.waitFor(async () => expect(await store.load(SESSION)).toHaveLength(count), {
    timeout: 10_000,
  });
  return { store, list: await store.load(SESSION) };
}

const sidecar = () => sessionScopedPath(dir, SESSION, '.audit.jsonl');

describe('tool audit wiring', () => {
  it('records each tool call as a verified, scrubbed chain entry', async () => {
    const { events } = wire();
    executed(events);
    executed(events, { id: 'toolu_2', name: 'read', ok: false, output: 'ENOENT' });

    const { store, list } = await entries(2);
    expect(await store.verify(SESSION)).toEqual({ ok: true, entries: 2 });
    expect(list.map((e) => [e.toolName, e.toolUseId, e.isError])).toEqual([
      ['bash', 'toolu_1', false],
      ['read', 'toolu_2', true],
    ]);
    expect(JSON.stringify(list)).not.toContain(SECRET);
  });

  it('writes nothing while session.toolAudit is off, and starts when it is turned on', async () => {
    const { events, config } = wire({ enabled: false });
    executed(events);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(existsSync(sidecar())).toBe(false);

    config.session.toolAudit = true;
    executed(events, { id: 'toolu_2' });
    const { list } = await entries(1);
    expect(list[0]?.toolUseId).toBe('toolu_2');
  });

  it('records nothing without a secret scrubber, and says so once', async () => {
    const { events, log } = wire({ scrubber: undefined });
    executed(events);
    executed(events);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(existsSync(sidecar())).toBe(false);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('skips calls that carry no session id', async () => {
    const { events } = wire();
    executed(events, { sessionId: undefined });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(existsSync(sidecar())).toBe(false);
  });

  it('a failing store is logged once and never reaches the tool call', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const failing = {
        record: vi.fn(async () => {
          throw new Error('disk full');
        }),
      } as unknown as ToolAuditLog;
      const { events, log } = wire({ createLog: () => failing });
      expect(() => executed(events)).not.toThrow();
      executed(events);
      await vi.waitFor(() => expect(failing.record).toHaveBeenCalledTimes(2), { timeout: 10_000 });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(log.warn).toHaveBeenCalledTimes(1);
      expect(vi.mocked(log.warn).mock.calls[0]?.[0]).toContain('disk full');
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('settle waits for queued writes, for a host shutting down', async () => {
    const events = new EventBus();
    const wiring = wireToolAuditLog({
      events,
      sessionsDir: dir,
      getConfig: () => ({ session: { toolAudit: true } }),
      scrubber: new DefaultSecretScrubber(),
      logger: logger(),
    });
    disposers.push(wiring);
    executed(events);
    executed(events, { id: 'toolu_2' });
    await wiring.settle();
    expect(await new ToolAuditLog({ dir }).load(SESSION)).toHaveLength(2);
  });

  it('wiring the same bus twice records each call once', async () => {
    const { events } = wire();
    disposers.push(
      wireToolAuditLog({
        events,
        sessionsDir: dir,
        getConfig: () => ({ session: { toolAudit: true } }),
        scrubber: new DefaultSecretScrubber(),
        logger: logger(),
      }),
    );
    executed(events);
    executed(events, { id: 'toolu_2' });
    const { list } = await entries(2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await new ToolAuditLog({ dir }).load(SESSION)).map((e) => e.toolUseId)).toEqual(
      list.map((e) => e.toolUseId),
    );
    expect(list.map((e) => e.toolUseId)).toEqual(['toolu_1', 'toolu_2']);
  });

  it('resolves the sessions directory per call, so a session in another project writes there', async () => {
    const other = mkdtempSync(join(tmpdir(), 'wstack-tool-audit-other-'));
    try {
      const events = new EventBus();
      let current = dir;
      disposers.push(
        wireToolAuditLog({
          events,
          sessionsDir: (sessionId) => {
            expect(sessionId).toBe(SESSION);
            return current;
          },
          getConfig: () => ({ session: { toolAudit: true } }),
          scrubber: new DefaultSecretScrubber(),
          logger: logger(),
        }),
      );
      executed(events);
      await entries(1);
      current = other;
      executed(events, { id: 'toolu_2' });
      const moved = new ToolAuditLog({ dir: other });
      await vi.waitFor(async () => expect(await moved.load(SESSION)).toHaveLength(1), {
        timeout: 10_000,
      });
      expect((await moved.load(SESSION))[0]?.toolUseId).toBe('toolu_2');
      expect(await new ToolAuditLog({ dir }).load(SESSION)).toHaveLength(1);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });
});
