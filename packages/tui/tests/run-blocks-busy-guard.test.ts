import { consumeBtwNotes, setBtwNote, setUserBtwInstruction } from '@wrongstack/core/agent';
import { PROMPT_JOURNAL_RAW_MARKER } from '@wrongstack/core/prompts';
import { describe, expect, it, vi } from 'vitest';
import { createRunBlocksController, type RunBlocksRefs } from '../src/run-blocks-controller.js';

/**
 * The bug this pins: `runBlocks` had NO busy guard even though both
 * wait-loop callers (mid-run steer, /steer runText) documented one — a
 * second call while a run was in flight clobbered `activeController`
 * (making the first run un-abortable) and interleaved two streams into one
 * session JSONL. The guard keys on `activeController` (set/cleared
 * synchronously inside runBlocks), NOT on the React-committed status cell,
 * so the tail queue-drain — which fires one frame before the status cell
 * flips back to 'idle' — keeps working.
 */

type QueueItem = { displayText: string; blocks: unknown[]; journalRaw?: string | undefined };

function makeRefs(queue: QueueItem[] = []): RunBlocksRefs {
  return {
    sessionGeneration: { current: 1 },
    activeRunGeneration: { current: 0 },
    activeRunSettled: { current: Promise.resolve() },
    activeController: { current: null },
    interrupts: { current: 0 },
    assistantCommitted: { current: false },
    streamingText: { current: '' },
    streamSegments: { current: [] },
    pendingDelta: { current: '' },
    flushTimer: { current: null },
    chime: { current: false },
    state: { current: { queue } as never },
  } as never;
}

function makeHost(refs: RunBlocksRefs) {
  const run = vi.fn().mockResolvedValue({ status: 'done', iterations: 1 });
  const dispatch = vi.fn((action: { type: string }) => {
    // Mirror the real reducer's queue behavior so the tail drain terminates.
    if (action.type === 'dequeueFirst') {
      const state = refs.state.current as { queue: QueueItem[] };
      refs.state.current = { ...state, queue: state.queue.slice(1) } as never;
    }
  });
  const host = {
    capabilities: {
      agent: {
        run,
        ctx: {
          provider: { id: 'p', capabilities: { vision: false } },
          model: 'm',
          meta: {} as Record<string, unknown>,
        },
      },
      visionAdapters: [],
    },
    refs,
    dispatch,
  };
  return { host: host as never, run, dispatch };
}

const textBlocks = (text: string) => [{ type: 'text', text }] as never;

describe('runBlocks busy guard', () => {
  it('queues instead of clobbering an in-flight run', async () => {
    const refs = makeRefs();
    const { host, run, dispatch } = makeHost(refs);
    const inFlight = new AbortController();
    refs.activeController.current = inFlight;

    const runBlocks = createRunBlocksController(host);
    await runBlocks(textBlocks('second request'));

    expect(run, 'a second concurrent agent.run() was started').not.toHaveBeenCalled();
    expect(refs.activeController.current, 'the first run lost its controller').toBe(inFlight);
    expect(dispatch).toHaveBeenCalledWith({
      type: 'enqueue',
      item: { displayText: 'second request', blocks: textBlocks('second request') },
    });
    expect(dispatch).not.toHaveBeenCalledWith({ type: 'status', status: 'running' });
  });

  it('runs normally when idle and clears the controller afterwards', async () => {
    const refs = makeRefs();
    const { host, run, dispatch } = makeHost(refs);

    const runBlocks = createRunBlocksController(host);
    await runBlocks(textBlocks('hello'));

    expect(run).toHaveBeenCalledTimes(1);
    expect(refs.activeController.current).toBeNull();
    expect(dispatch).toHaveBeenCalledWith({ type: 'status', status: 'running' });
    expect(dispatch).toHaveBeenCalledWith({ type: 'status', status: 'idle' });
  });

  it('reports a completed run to the optional lifecycle observer', async () => {
    const refs = makeRefs();
    const { host } = makeHost(refs);
    const onRunFinished = vi.fn();
    (
      host as { capabilities: { onRunFinished?: typeof onRunFinished } }
    ).capabilities.onRunFinished = onRunFinished;

    await createRunBlocksController(host)(textBlocks('bughunt round'));

    expect(onRunFinished).toHaveBeenCalledWith('done');
  });

  it('does not publish next steps while a self-managed bug-hunt loop is active', async () => {
    const refs = makeRefs();
    const { host, run } = makeHost(refs);
    const onSuggestionsParsed = vi.fn();
    const predictNext = vi.fn();
    run.mockResolvedValueOnce({
      status: 'done',
      iterations: 1,
      finalText: '<nextsteps>noise</nextsteps>',
    });
    Object.assign((host as { capabilities: Record<string, unknown> }).capabilities, {
      onSuggestionsParsed,
      predictNext,
      shouldSuppressNextSteps: () => true,
    });

    await createRunBlocksController(host)(textBlocks('bughunt round'));

    expect(onSuggestionsParsed).not.toHaveBeenCalled();
    expect(predictNext).not.toHaveBeenCalled();
  });

  it('still drains the FIFO queue after the run (guard must not block the tail call)', async () => {
    const refs = makeRefs([{ displayText: 'queued', blocks: textBlocks('queued') }]);
    const { host, run, dispatch } = makeHost(refs);

    const runBlocks = createRunBlocksController(host);
    await runBlocks(textBlocks('first'));

    expect(run).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledWith({ type: 'dequeueFirst' });
  });

  it('stamps the drained item journalRaw into ctx.meta right before that item runs', async () => {
    const refs = makeRefs([
      {
        displayText: 'refined queued',
        blocks: textBlocks('refined queued'),
        journalRaw: 'raw original',
      },
    ]);
    const { host, run } = makeHost(refs);
    const agent = (host as { capabilities: { agent: { ctx: { meta: Record<string, unknown> } } } })
      .capabilities.agent;

    const runBlocks = createRunBlocksController(host);
    await runBlocks(textBlocks('first'));

    // The drain stamped the head's journalRaw before running it, so the
    // recorder's userInput middleware consumes it for exactly that turn. The
    // mock agent.run does not run the recorder, so the marker is still set.
    expect(run).toHaveBeenCalledTimes(2);
    expect(agent.ctx.meta[PROMPT_JOURNAL_RAW_MARKER]).toBe('raw original');
  });

  it('never queues an auto-wake turn while a run is in flight', async () => {
    const refs = makeRefs();
    const { host, run, dispatch } = makeHost(refs);
    refs.activeController.current = new AbortController();

    await createRunBlocksController(host)(textBlocks('[AUTO-WAKE] x'), { origin: 'auto_wake' });

    expect(run).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'enqueue' }));
  });

  it('reports user runs (not auto-wake runs) and the idle-after-run check only when the queue is empty', async () => {
    const refs = makeRefs([{ displayText: 'queued', blocks: textBlocks('queued') }]);
    const { host } = makeHost(refs);
    const onUserRun = vi.fn();
    const onIdleAfterRun = vi.fn();
    Object.assign((host as { capabilities: Record<string, unknown> }).capabilities, {
      onUserRun,
      onIdleAfterRun,
    });
    const runBlocks = createRunBlocksController(host);

    await runBlocks(textBlocks('first'));
    // first + drained queue item are both user runs; the check fires once, at the tail.
    expect(onUserRun).toHaveBeenCalledTimes(2);
    expect(onIdleAfterRun).toHaveBeenCalledTimes(1);

    await runBlocks(textBlocks('[AUTO-WAKE] y'), { origin: 'auto_wake' });
    expect(onUserRun).toHaveBeenCalledTimes(2);
    expect(onIdleAfterRun).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['done', 2],
    ['aborted', 1],
    ['failed', 1],
  ] as const)(
    'gives a user note accepted as the run closes a turn only after a finished run (%s)',
    async (status, runs) => {
      const refs = makeRefs();
      const { host, run } = makeHost(refs);
      const { ctx } = (host as { capabilities: { agent: { ctx: never } } }).capabilities.agent;
      run.mockImplementationOnce(async () => {
        setUserBtwInstruction(ctx, 'btw:late', 'one more thing');
        return { status, iterations: 1 };
      });
      const read: string[] = [];
      run.mockImplementationOnce(async () => {
        read.push(...consumeBtwNotes(ctx));
        return { status: 'done', iterations: 1 };
      });
      await createRunBlocksController(host)(textBlocks('first'));
      expect(run).toHaveBeenCalledTimes(runs);
      expect(read.join()).toBe(runs === 2 ? 'User instruction:\none more thing' : '');
    },
  );

  it('does not start a turn for ambient notes', async () => {
    const { host, run } = makeHost(makeRefs());
    const { ctx } = (host as { capabilities: { agent: { ctx: never } } }).capabilities.agent;
    setBtwNote(ctx, '[MAILBOX BTW] fyi');
    await createRunBlocksController(host)(textBlocks('first'));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('skips the idle-after-run check after a user abort', async () => {
    const refs = makeRefs();
    const { host, run } = makeHost(refs);
    run.mockResolvedValueOnce({ status: 'aborted', iterations: 1 });
    const onIdleAfterRun = vi.fn();
    Object.assign((host as { capabilities: Record<string, unknown> }).capabilities, {
      onIdleAfterRun,
    });

    await createRunBlocksController(host)(textBlocks('stopped'));

    expect(onIdleAfterRun).not.toHaveBeenCalled();
  });

  it('carries a pending journal marker onto the re-enqueued item instead of orphaning it', async () => {
    const refs = makeRefs();
    const { host, dispatch } = makeHost(refs);
    const agent = (host as { capabilities: { agent: { ctx: { meta: Record<string, unknown> } } } })
      .capabilities.agent;
    agent.ctx.meta[PROMPT_JOURNAL_RAW_MARKER] = 'raw original';
    const inFlight = new AbortController();
    refs.activeController.current = inFlight;

    const runBlocks = createRunBlocksController(host);
    await runBlocks(textBlocks('second request'));

    // Entry-capture moved the marker onto the item; the slot is cleared so an
    // unrelated later turn cannot consume it.
    expect(dispatch).toHaveBeenCalledWith({
      type: 'enqueue',
      item: {
        displayText: 'second request',
        blocks: textBlocks('second request'),
        journalRaw: 'raw original',
      },
    });
    expect(agent.ctx.meta[PROMPT_JOURNAL_RAW_MARKER]).toBeUndefined();
  });
});
