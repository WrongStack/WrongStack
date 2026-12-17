import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Container, EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import { DefaultSecretScrubber } from '@wrongstack/core/security';
import { ToolAuditLog } from '@wrongstack/core/storage';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wireStandaloneToolAudit } from '../src/server/start-webui-tool-audit.js';

const LEADER = 'sess_01JWEBUITOOLAUDITLEADER00';
const OTHER_TAB = 'sess_01JWEBUITOOLAUDITOTHERTAB';

let globalRoot: string;
let wirings: Array<{ dispose(): void }>;

beforeEach(() => {
  globalRoot = mkdtempSync(path.join(tmpdir(), 'wstack-webui-audit-'));
  wirings = [];
});

afterEach(() => {
  for (const wiring of wirings) wiring.dispose();
  rmSync(globalRoot, { recursive: true, force: true });
});

function container(): Container {
  const c = new Container();
  c.bind(TOKENS.SecretScrubber, () => new DefaultSecretScrubber());
  return c;
}

const sessionsOf = (projectRoot: string) =>
  resolveWstackPaths({ projectRoot, globalRoot }).projectSessions;

function executed(events: EventBus, sessionId: string, id: string): void {
  events.emit('tool.executed', {
    sessionId,
    id,
    name: 'read',
    durationMs: 1,
    ok: true,
    input: { path: 'README.md' },
    output: 'hello',
  } as never);
}

describe('standalone WebUI tool audit', () => {
  it("writes each call into its own session's project, and shutdown waits for it", async () => {
    const events = new EventBus();
    const repoA = path.resolve(globalRoot, 'repo-a');
    const repoB = path.resolve(globalRoot, 'repo-b');
    const wiring = wireStandaloneToolAudit({
      opts: {},
      events,
      getSessionProjectRoot: (sessionId) => (sessionId === OTHER_TAB ? repoB : repoA),
      wpaths: { globalRoot },
      getConfig: () => ({ session: { toolAudit: true } }),
      container: container(),
      logger: { warn: vi.fn() },
    });
    expect(wiring).toBeDefined();
    if (wiring) wirings.push(wiring);

    executed(events, LEADER, 'toolu_a');
    executed(events, OTHER_TAB, 'toolu_b');
    await wiring?.settle();

    const a = new ToolAuditLog({ dir: sessionsOf(repoA) });
    const b = new ToolAuditLog({ dir: sessionsOf(repoB) });
    expect((await a.load(LEADER)).map((e) => e.toolUseId)).toEqual(['toolu_a']);
    expect((await b.load(OTHER_TAB)).map((e) => e.toolUseId)).toEqual(['toolu_b']);
    expect(await a.verify(LEADER)).toEqual({ ok: true, entries: 1 });
    expect(await a.load(OTHER_TAB)).toEqual([]);
  });

  it('leaves a bus the caller handed in to the caller', async () => {
    const events = new EventBus();
    const repo = path.resolve(globalRoot, 'repo');
    const wiring = wireStandaloneToolAudit({
      opts: { services: { events } as never },
      events,
      getSessionProjectRoot: () => repo,
      wpaths: { globalRoot },
      getConfig: () => ({ session: { toolAudit: true } }),
      container: container(),
      logger: { warn: vi.fn() },
    });
    expect(wiring).toBeUndefined();
    executed(events, LEADER, 'toolu_a');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await new ToolAuditLog({ dir: sessionsOf(repo) }).load(LEADER)).toEqual([]);
  });
});
