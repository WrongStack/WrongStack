import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { leaderDeliveryHub, renderLeaderDeliveryBlock } from '@wrongstack/coordination';
import type { Snapshot, TechStackJob } from '@wrongstack/techstack';
import { TechStackEngine, TechStackStore } from '@wrongstack/techstack';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleTechStackAnalyze } from '../src/server/techstack-handlers.js';
import { chatSessionOf, deliverReportToChat } from '../src/server/techstack-report-delivery.js';

let store: TechStackStore;
let chat = 0;
let session: string;
beforeEach(() => {
  store = new TechStackStore({ projectSlug: 'p', dbPath: ':memory:' });
  session = `chat-${++chat}`;
});
afterEach(() => store.close());

const snapshot = (id: string): Snapshot => ({
  id,
  projectId: 'p',
  targetRoot: '/r',
  fingerprint: 'f',
  createdAt: '2026-01-01T00:00:00.000Z',
  workspaces: [],
  dependencies: [],
  findings: [],
  coverage: 'full',
  adapterVersion: '1',
});
const finish = (id: string) => {
  const job: TechStackJob = {
    id: `job-${id}`,
    projectId: 'p',
    targetRoot: '/r',
    kind: 'analyze',
    status: 'completed',
    fingerprint: 'f',
    requestedBy: 'webui',
    sessionId: session,
    createdAt: '2026-01-01T00:00:00.000Z',
    progress: { phase: 'completed', completed: 1, total: 1 },
  };
  store.finishAnalysis(snapshot(id), job, true);
};

describe('TechStack report in the chat', () => {
  it('is plain text, because the chat row shows it as typed', async () => {
    finish('plain');
    await deliverReportToChat(store, session);
    const [notice] = leaderDeliveryHub.peek(session);
    const body = String((notice?.payload as { body?: string } | undefined)?.body);
    expect(body).toMatch(/^0 workspaces/);
    expect(body).not.toContain('**');
  });

  it('arrives once, starts no turn, and is not an order to the agent', async () => {
    finish('r1');
    expect(await deliverReportToChat(store, session)).toBe(1);
    expect(await deliverReportToChat(store, session)).toBe(0);
    const [notice, ...rest] = leaderDeliveryHub.peek(session);
    expect(rest).toEqual([]);
    expect(notice).toMatchObject({
      wake: false,
      payload: { title: 'TechStack report ready', informational: true },
    });
    const text = renderLeaderDeliveryBlock(notice!);
    expect(text).toContain('0 dependencies');
    expect(text).toContain('do not act on it by yourself');
    expect(text).not.toContain('Act on it, or stop');
  });

  it('deduplicates reports within each conversation (F4229)', async () => {
    finish('shared');
    const other = `${session}-other`;
    store.createOutbox('second', 'shared', other);
    expect(await deliverReportToChat(store, session)).toBe(1);
    expect(leaderDeliveryHub.pending(session)).toBe(1);
    expect(leaderDeliveryHub.pending(other)).toBe(0);
    expect(await deliverReportToChat(store, other)).toBe(1);
    expect(leaderDeliveryHub.pending(other)).toBe(1);
    store.createOutbox('retry', 'shared', other);
    await deliverReportToChat(store, other);
    expect(leaderDeliveryHub.pending(other)).toBe(1);
    expect(leaderDeliveryHub.pending(session)).toBe(1);
  });

  it('goes only to the conversation that asked', async () => {
    finish('r2');
    expect(await deliverReportToChat(store, 'another-chat')).toBe(0);
    expect(leaderDeliveryHub.peek('another-chat')).toEqual([]);
    expect(await deliverReportToChat(store, session)).toBe(1);
  });

  it.each([
    ['full', true],
    ['enrich', true],
    ['inventory', false],
  ])('follows an analysis of depth %s: %s', async (depth, delivered) => {
    const analyze = vi.fn(async (_project: string, _options: Record<string, unknown>) => ({
      snapshot: snapshot('s'),
    }));
    const req = Object.assign(Readable.from([JSON.stringify({ depth })]), {
      url: `/api/techstack/analyze?sessionId=${session}`,
    });
    await handleTechStackAnalyze(
      req as never,
      { writeHead: () => {}, end: () => {} } as never,
      { projectId: 'p', projectRoot: '/r', store, engine: { analyze } } as never,
    );
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    const options = analyze.mock.calls[0]![1];
    expect(options['sessionId']).toBe(delivered ? session : undefined);
    expect(options['autoDeliver']).toBe(delivered ? true : undefined);
  });

  it.each([
    ['finished', 1],
    ['cancelled', 0],
  ])('a really %s analysis leaves %i report in the chat', async (end, reports) => {
    const root = mkdtempSync(join(tmpdir(), 'techstack-chat-'));
    try {
      // No dependencies: the analysis asks no registry.
      writeFileSync(join(root, 'package.json'), '{"name":"empty"}');
      const runningJobs = new Map<string, AbortController>();
      const events: string[] = [];
      const req = Object.assign(Readable.from(['{"depth":"enrich"}']), {
        url: `/api/techstack/analyze?sessionId=${session}`,
      });
      await handleTechStackAnalyze(req as never, { writeHead: () => {}, end: () => {} } as never, {
        projectId: root,
        projectRoot: root,
        store,
        engine: new TechStackEngine(store),
        runningJobs,
        emit: (event) => events.push(event.type),
      });
      if (end === 'cancelled') for (const job of runningJobs.values()) job.abort();
      await vi.waitFor(() => expect(runningJobs.size).toBe(0), { timeout: 10_000 });
      await vi.waitFor(() => expect(leaderDeliveryHub.pending(session)).toBe(reports));
      expect(events.at(-1)).toBe(
        reports ? 'techstack.snapshot.updated' : 'techstack.job.cancelled',
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reads the conversation from the request and refuses a malformed one', () => {
    expect(chatSessionOf('/api/techstack/analyze?sessionId=2026-12%2Fabc')).toBe('2026-12/abc');
    for (const url of [undefined, '/x', '/x?sessionId=', '/x?sessionId=a%00b'])
      expect(chatSessionOf(url)).toBeUndefined();
    expect(chatSessionOf(`/x?sessionId=${'a'.repeat(513)}`)).toBeUndefined();
  });
});
