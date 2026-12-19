import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { handleLoomChatRoute } from '../src/server/loom-chat-routes.js';
import { loomHostFor } from '../src/server/loom-host.js';
import type { LoomRouteContext } from '../src/server/loom-routes.js';

/**
 * The `loom.chat.*` routes end to end: chat runs are bound to one session and
 * the project, starts dedupe per requestId, approvals carry the journal-seq
 * fence, and the state survives a fresh route handler (a reconnect).
 */

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../cli/dist/index.js');

let root: string;
let project: string;
const saved = { ...process.env };
const frames: { type: string; payload: Record<string, unknown> }[] = [];
const approvalErrors = new Map<string, string>();

function observeDriver({ type, payload }: { type: string; payload: unknown }) {
  if (
    type === 'loom.error' &&
    payload &&
    typeof payload === 'object' &&
    'request' in payload &&
    payload.request === 'loom.run.approve' &&
    'runId' in payload &&
    typeof payload.runId === 'string' &&
    'message' in payload &&
    typeof payload.message === 'string'
  ) {
    approvalErrors.set(payload.runId, payload.message);
  }
}

const ws = {
  readyState: WebSocket.OPEN,
  bufferedAmount: 0,
  send: (data: string) => frames.push(JSON.parse(data)),
} as unknown as WebSocket;

const ctx = (): LoomRouteContext => ({
  getProjectRoot: () => project,
  broadcast: () => undefined,
  trustBoundary: {
    evaluate: async () => ({ kind: 'allow', reason: 'test' }),
  } as never,
  hasConversation: (sessionId) => sessionId.startsWith('2026-12-10/'),
});

/** One chat request through one route handler; the last frame is the reply. */
async function chat(type: string, payload: Record<string, unknown> = {}) {
  frames.length = 0;
  const host = loomHostFor(project, observeDriver);
  expect(await handleLoomChatRoute(ws, { type, payload } as never, ctx(), host)).toBe(true);
  return frames.at(-1) as { type: string; payload: Record<string, unknown> };
}

async function until<T>(read: () => Promise<T | undefined>, ms = 45_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 200));
  }
}

type ChatRun = {
  runId: string;
  ref: string;
  status: string;
  approval?: { seq: number };
  result?: string;
};

const chatRuns = async (sessionId: string, token = 't1'): Promise<ChatRun[]> => {
  const reply = await chat('loom.chat.list', { sessionId, token });
  return reply.payload['runs'] as ChatRun[];
};

beforeAll(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-chat-'));
  project = path.join(root, 'project');
  mkdirSync(project, { recursive: true });
  process.env['WRONGSTACK_HOME'] = path.join(root, 'home');
  process.env['WRONGSTACK_LOOM_WSTACK'] = CLI;
  const pipelines = path.join(root, 'home', 'loom', 'pipelines');
  mkdirSync(pipelines, { recursive: true });
  writeFileSync(
    path.join(pipelines, 'gated.loom.yaml'),
    `loom: 1
id: gated
nodes:
  first: { type: check, run: "echo first" }
  ask: { type: approval, message: "Ship it?", options: [go, stop] }
edges:
  - first -> ask
  - { from: ask, to: end.success, when: "ask.output.choice == 'go'" }
  - { from: ask, to: end.failure, when: else }
output:
  choice: "{{ ask.output.choice }}"
`,
  );
});

afterAll(async () => {
  process.env = { ...saved };
  // A driver may still be exiting when the last poll saw success; wait for the
  // real event (no live drivers) before removing the tree, and retry the
  // removal because Windows releases the last handle slightly after exit.
  const host = loomHostFor(project, () => undefined);
  host.stop();
  const deadline = Date.now() + 5_000;
  while (host.activeDrivers().length > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      rmSync(root, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
});

describe('loom.chat.* routes', () => {
  it('guards the payload: correlation token and a known conversation id', async () => {
    const noToken = await chat('loom.chat.list', { sessionId: '2026-12-10/s1' });
    expect(noToken.type).toBe('loom.error');
    expect(noToken.payload['message']).toMatch(/token/);

    const traversal = await chat('loom.chat.list', { sessionId: '../escape', token: 't1' });
    expect(traversal.type).toBe('loom.error');
    expect(traversal.payload['message']).toMatch(/conversation id/);

    const unknown = await chat('loom.chat.list', { sessionId: '2025-01-01/ghost', token: 't1' });
    expect(unknown.type).toBe('loom.error');
    expect(unknown.payload['message']).toMatch(/No conversation/);
  });

  it('lists an empty chat, then dedupes a start by requestId', async () => {
    const empty = await chat('loom.chat.list', { sessionId: '2026-12-10/s1', token: 't1' });
    expect(empty.type).toBe('loom.chat.state');
    expect(empty.payload['sessionId']).toBe('2026-12-10/s1');
    expect(empty.payload['token']).toBe('t1');
    expect(empty.payload['runs']).toEqual([]);

    const start = {
      sessionId: '2026-12-10/s1',
      token: 't1',
      requestId: 'r-1',
      ref: 'gated',
      inputs: {},
    };
    const first = await chat('loom.chat.start', start);
    expect(first.type).toBe('loom.chat.state');
    expect(first.payload['token']).toBe('t1');
    const runs = first.payload['runs'] as ChatRun[];
    expect(runs).toHaveLength(1);
    expect(runs[0]?.ref).toBe('gated');
    // The ack is an honest "starting" — never a granted decision.
    expect(['starting', 'running', 'waiting']).toContain(runs[0]?.status);

    // A retried start with the same requestId returns the same run, no second start.
    const again = await chat('loom.chat.start', start);
    expect((again.payload['runs'] as ChatRun[]).map((r) => r.runId)).toEqual(
      runs.map((r) => r.runId),
    );

    // A different requestId is a second run.
    const second = await chat('loom.chat.start', { ...start, requestId: 'r-2' });
    expect((second.payload['runs'] as ChatRun[]).length).toBe(2);
  }, 90_000);

  it('carries the approval with its journal seq, refuses a stale answer, then finishes', async () => {
    const runs = await chatRuns('2026-12-10/s1');
    const run = runs.at(-1) as ChatRun;
    await until(async () =>
      (await chatRuns('2026-12-10/s1')).find((r) => r.runId === run.runId)?.approval
        ? true
        : undefined,
    );
    const waiting = (await chatRuns('2026-12-10/s1')).find((r) => r.runId === run.runId) as ChatRun;
    expect(waiting.status).toBe('waiting');
    expect(waiting.approval?.seq).toBeGreaterThan(0);
    const seq = waiting.approval?.seq as number;

    // A stale answer is refused: the run stays on the same approval request.
    const stale = await chat('loom.chat.approve', {
      sessionId: '2026-12-10/s1',
      token: 't1',
      runId: run.runId,
      approvalSeq: seq + 500,
      choice: 'go',
    });
    expect(stale.type).toBe('loom.chat.state');
    // The unchanged seq alone can be observed before the stale driver even starts.
    const refusal = await until(async () => approvalErrors.get(run.runId));
    expect(refusal).toContain(`Approval ${seq + 500} is stale`);
    approvalErrors.delete(run.runId);
    const pending = (await chatRuns('2026-12-10/s1')).find((r) => r.runId === run.runId);
    expect(pending).toMatchObject({ status: 'waiting', approval: { seq } });

    // The current seq continues the run to its result string.
    const accepted = await chat('loom.chat.approve', {
      sessionId: '2026-12-10/s1',
      token: 't1',
      runId: run.runId,
      approvalSeq: seq,
      choice: 'go',
    });
    expect(accepted.type).toBe('loom.chat.state');
    const done = await until(async () => {
      const error = approvalErrors.get(run.runId);
      if (error) throw new Error(error);
      const current = (await chatRuns('2026-12-10/s1')).find((r) => r.runId === run.runId);
      return current?.status === 'success' ? current : undefined;
    });
    expect(done.result).toContain('"choice":"go"');
  }, 120_000);

  it('keeps the chat durable for a fresh handler (a reconnect)', async () => {
    const runs = await chatRuns('2026-12-10/s1');
    expect(runs.length).toBeGreaterThanOrEqual(2);
    // A different session sees none of them.
    const other = await chatRuns('2026-12-10/s2');
    expect(other).toEqual([]);
  }, 60_000);
});
