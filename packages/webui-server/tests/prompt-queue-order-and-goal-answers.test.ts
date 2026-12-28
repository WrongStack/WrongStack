import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { createConversationOperations } from '../src/server/conversation-operations.js';
import { handleGoalStateMutation } from '../src/server/goal-handlers.js';
import { assessGoal } from '../src/server/goal-workers.js';
import { createSessionPromptQueue } from '../src/server/session-prompt-queue.js';

const pdf = vi.hoisted(() => ({ gate: undefined as Promise<void> | undefined }));
vi.mock('../src/server/incoming-documents.js', () => ({
  pdfPromptBlocks: async (pdfs: readonly unknown[]) => {
    if (pdfs.length > 0) await pdf.gate;
    return [];
  },
}));

type Gate = <T>(operation: () => Promise<T>) => Promise<T>;

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
};

function host(withSessionTransition: Gate) {
  const locks = new Map<string, AbortController>();
  const run = vi.fn(async (_input: unknown) => ({
    status: 'done',
    iterations: 1,
    finalText: 'ok',
  }));
  const ops = createConversationOperations({
    getAgent: () =>
      ({
        run,
        ctx: {
          provider: { id: 'p', capabilities: { vision: true } },
          model: 'm',
          messages: [],
          meta: {},
        },
        tools: { list: () => [] },
      }) as never,
    getSessionId: () => 's1',
    runControl: {
      begin: (_ws, sessionId) => {
        if (locks.has(sessionId)) return undefined;
        const controller = new AbortController();
        locks.set(sessionId, controller);
        return controller;
      },
      end: (_ws, sessionId, controller) => {
        if (locks.get(sessionId) === controller) locks.delete(sessionId);
      },
      abort: vi.fn(),
    },
    pendingConfirms: new Map(),
    submitUserInput: vi.fn(),
    send: vi.fn(),
    notifyAbort: vi.fn(),
    broadcast: vi.fn(),
    withSessionTransition,
  });
  return { ops, run };
}

afterEach(() => {
  pdf.gate = undefined;
  vi.unstubAllEnvs();
});

describe('prompt queue races', () => {
  /** A host whose first turn start waits in the session transition gate. */
  function parked() {
    const entered = deferred();
    const open = deferred();
    const h = host(async (operation) => {
      entered.resolve();
      await open.promise;
      return operation();
    });
    return { ...h, entered: entered.promise, open: open.resolve };
  }

  it('does not run a prompt removed while its turn was waiting to start (F3700)', async () => {
    const h = parked();
    const added = await h.ops.promptQueue.add('s1', { text: 'delete me' });
    await h.entered;
    expect(await h.ops.promptQueue.remove('s1', added.ok ? added.item.id : '')).toBe(true);
    h.open();
    await flush();
    expect(h.run).not.toHaveBeenCalled();
  });

  it('runs the next prompt when the front one was removed before it started (F3700)', async () => {
    const h = parked();
    const added = await h.ops.promptQueue.add('s1', { text: 'delete me' });
    await h.entered;
    await h.ops.promptQueue.add('s1', { text: 'keep me' });
    await h.ops.promptQueue.remove('s1', added.ok ? added.item.id : '');
    h.open();
    await flush();
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(h.run.mock.calls[0]?.[0])).toContain('keep me');
    expect(await h.ops.promptQueue.list('s1')).toEqual([]);
  });

  it('does not run a prompt cleared while its turn was waiting to start (F3700)', async () => {
    const h = parked();
    await h.ops.promptQueue.add('s1', { text: 'clear me' });
    await h.entered;
    expect(await h.ops.promptQueue.clear('s1')).toBe(1);
    h.open();
    await flush();
    expect(h.run).not.toHaveBeenCalled();
  });

  it('runs a prompt queued behind a user turn whose setup failed (F3701)', async () => {
    const inSetup = deferred();
    const open = deferred();
    let first = true;
    const h = host(async (operation) => {
      const mine = first;
      first = false;
      const value = await operation();
      if (!mine) return value;
      inSetup.resolve();
      await open.promise;
      throw new Error('setup failed');
    });
    const ws = {} as WebSocket;
    const turn = h.ops.userMessage(ws, {
      type: 'user_message',
      payload: { sessionId: 's1', id: 'm1', content: 'A' },
    } as never);
    await inSetup.promise;
    await h.ops.queue?.(ws, {
      type: 'queue.add',
      payload: { sessionId: 's1', text: 'B' },
    } as never);
    await flush();
    expect(h.run).not.toHaveBeenCalled();
    open.resolve();
    await turn;
    await flush();
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(await h.ops.promptQueue.list('s1')).toEqual([]);
  });

  it('does not retry a queued prompt whose own setup keeps failing (F3701)', async () => {
    let starts = 0;
    const h = host(async () => {
      starts++;
      throw new Error('setup failed');
    });
    await h.ops.promptQueue.add('s1', { text: 'poison' });
    await flush();
    expect(starts).toBe(1);
    expect((await h.ops.promptQueue.list('s1')).map((p) => p.text)).toEqual(['poison']);
  });

  it('keeps the order prompts were queued in while a PDF is prepared (F3702)', async () => {
    const parsed = deferred();
    pdf.gate = parsed.promise;
    const queue = createSessionPromptQueue({
      isBusy: () => true,
      startTurn: async () => false,
      broadcast: () => {},
    });
    const image = {
      data: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
      mediaType: 'application/pdf',
      name: 'spec.pdf',
    };
    const first = queue.add('s1', { text: 'read this', images: [image] });
    // Refused at once, while the PDF is still being prepared.
    expect((await queue.add('s1', { text: ' ' })).ok).toBe(false);
    const second = queue.add('s1', { text: 'then do it' });
    const other = await queue.add('s2', { text: 'another session does not wait' });
    expect(other.ok).toBe(true);
    await flush();
    parsed.resolve();
    expect([(await first).ok, (await second).ok]).toEqual([true, true]);
    expect((await queue.list('s1')).map((p) => p.text)).toEqual(['read this', 'then do it']);
  });
});

describe('persistent mission resume', () => {
  it.each([
    ['paused', 'active', false],
    ['completed', 'completed', true],
    ['abandoned', 'abandoned', true],
  ])('from %s ends %s (F3703)', async (from, to, refused) => {
    const base = await mkdtemp(join(tmpdir(), 'goal-mission-resume-'));
    try {
      vi.stubEnv('WRONGSTACK_HOME', join(base, 'home'));
      const projectRoot = join(base, 'project');
      const file = resolveWstackPaths({ projectRoot }).projectGoal;
      const read = async () => JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
      await handleGoalStateMutation(projectRoot, 'goal-state.set', { goal: 'Ship it' }, vi.fn());
      await writeFile(file, JSON.stringify({ ...(await read()), goalState: from }));
      const sent: string[] = [];
      await handleGoalStateMutation(projectRoot, 'goal-state.resume', {}, (m) => sent.push(m.type));
      expect((await read())['goalState']).toBe(to);
      expect(sent.includes('goal-state.error')).toBe(refused);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe('goal assessment', () => {
  const answer = JSON.stringify({
    realistic: true,
    durationClaimed: null,
    explanation: 'fine',
    recommendedDuration: null,
    concerns: [],
  });
  const assessHost = () =>
    ({
      assessAbort: null,
      assessSeq: 0,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
      taskAgentFactory: async () => ({
        agent: {
          run: (prompt: string, { signal }: { signal: AbortSignal }) =>
            prompt.includes('SLOW')
              ? new Promise((resolve) =>
                  signal.addEventListener('abort', () => resolve({ status: 'aborted' })),
                )
              : Promise.resolve({ status: 'done', finalText: answer }),
        },
      }),
    }) as never;
  const page = () => {
    const got: Array<{ payload: { reqSeq: number; parseFailed: boolean } }> = [];
    const ws = {
      readyState: 1,
      OPEN: 1,
      bufferedAmount: 0,
      send: (d: string) => got.push(JSON.parse(d)),
    };
    return { got, ws: ws as never };
  };

  it('answers a page whose assessment another page cut short (F3704)', async () => {
    const h = assessHost();
    const a = page();
    const b = page();
    const first = assessGoal(h, a.ws, { goal: 'SLOW', seq: 7 });
    await flush();
    await assessGoal(h, b.ws, { goal: 'quick', seq: 1 });
    await first;
    expect(a.got).toHaveLength(1);
    expect(a.got[0]?.payload).toMatchObject({ reqSeq: 7, parseFailed: true });
    expect(b.got[0]?.payload).toMatchObject({ reqSeq: 1, parseFailed: false });
  });

  it('still drops the stale answer when the same page asks again (F3704)', async () => {
    const h = assessHost();
    const a = page();
    const first = assessGoal(h, a.ws, { goal: 'SLOW', seq: 1 });
    await flush();
    await assessGoal(h, a.ws, { goal: 'quick', seq: 2 });
    await first;
    expect(a.got.map((m) => m.payload.reqSeq)).toEqual([2]);
  });
});
