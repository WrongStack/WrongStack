import { afterEach, describe, expect, it, vi } from 'vitest';
import { backendStream, DORMANT_STREAM_LIMIT, RECENT_JOURNAL_BYTES } from '../src/engine-stream';
import { request } from '../src/platform';

vi.mock('../src/platform', () => ({ request: vi.fn() }));
const mocked = vi.mocked(request);

afterEach(() => {
  vi.useRealTimers();
  mocked.mockReset();
});
describe('shared backend journal reader', () => {
  it('shares one outage across readers, including partial recovery and disposal', async () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    const reader = { changed() {}, onError };
    mocked.mockRejectedValue('socket (os error 10060)');
    const stopA = backendStream('engine', 'a-timeout').subscribe(reader);
    const stopB = backendStream('project', 'b-timeout').subscribe(reader);
    try {
      await vi.advanceTimersByTimeAsync(2000);
      expect(onError).toHaveBeenCalledTimes(1);
      mocked.mockResolvedValueOnce({ offset: 0, events: [] });
      await vi.advanceTimersByTimeAsync(4000);
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      stopA();
      stopB();
    }
    const stopC = backendStream('engine', 'c-timeout').subscribe(reader);
    try {
      await vi.advanceTimersByTimeAsync(2000);
      expect(onError).toHaveBeenCalledTimes(2);
    } finally {
      stopC();
    }
  });
  it('reports persistent host timeouts once per outage and other errors immediately', async () => {
    vi.useFakeTimers();
    const timeout = new Error('Connection failed (os error 10060)');
    mocked.mockRejectedValue(timeout);
    const onError = vi.fn();
    const stop = backendStream('engine', 'timeout-test').subscribe({ changed() {}, onError });
    try {
      await vi.advanceTimersByTimeAsync(1);
      expect(onError).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(6000);
      expect(onError).toHaveBeenCalledTimes(1);
      mocked.mockResolvedValueOnce({ offset: 0, events: [] });
      await vi.advanceTimersByTimeAsync(6000);
      expect(onError).toHaveBeenCalledTimes(2);
      mocked.mockRejectedValueOnce('Unknown session');
      await vi.advanceTimersByTimeAsync(1000);
      expect(onError).toHaveBeenLastCalledWith('Unknown session');
    } finally {
      stop();
    }
  });
  it('replays only the recent part of a project or profile journal, and a conversation whole', async () => {
    vi.useFakeTimers();
    const reads: Array<[string, Record<string, unknown>]> = [];
    mocked.mockImplementation(async (command, args) => {
      reads.push([command, args as Record<string, unknown>]);
      const offset = (args as { offset: number }).offset;
      // The host answers a `recent` first read from deep inside the journal.
      return offset === 0
        ? { offset: 900_000_000, events: [], hasMore: false, size: 900_000_000 }
        : { offset, events: [], hasMore: false };
    });
    const stops = [
      backendStream('project', 'recent-p').subscribe({ changed: () => {}, onError: () => {} }),
      backendStream('profile', '').subscribe({ changed: () => {}, onError: () => {} }),
      backendStream('engine', 'recent-e').subscribe({ changed: () => {}, onError: () => {} }),
    ];
    // The fixture returns an empty first page, so the next read uses the idle interval.
    await vi.advanceTimersByTimeAsync(500);
    const first = (command: string) => reads.find(([c]) => c === command)?.[1];
    expect(first('project.events')).toEqual({
      projectId: 'recent-p',
      offset: 0,
      recent: RECENT_JOURNAL_BYTES,
    });
    expect(first('profile.events')).toMatchObject({ offset: 0, recent: RECENT_JOURNAL_BYTES });
    expect(first('engine.events')).toEqual({ id: 'recent-e', offset: 0 });
    // Later polls continue from the position the host reported, without `recent`.
    const later = reads.filter(([c]) => c === 'project.events').slice(1);
    expect(later.length).toBeGreaterThan(0);
    for (const [, args] of later)
      expect(args).toEqual({ projectId: 'recent-p', offset: 900_000_000 });
    for (const stop of stops) stop();
  });
  it('waits quietly while the project services are still starting', async () => {
    vi.useFakeTimers();
    let ready = false;
    mocked.mockImplementation(async () => {
      if (!ready) throw new Error('Project services have not started');
      return { offset: 4, events: [{ type: 'session.title', payload: { title: 'Up' } }] };
    });
    const stream = backendStream('project', 'starting');
    const onError = vi.fn();
    const stop = stream.subscribe({ changed: () => {}, onError });
    await vi.advanceTimersByTimeAsync(3000);
    expect(onError).not.toHaveBeenCalled();
    ready = true;
    await vi.advanceTimersByTimeAsync(300);
    expect(stream.state.hydrating).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    stop();
  });
  it('reports services that never start once the grace has passed', async () => {
    vi.useFakeTimers();
    mocked.mockRejectedValue(new Error('Project services have not started'));
    const stream = backendStream('project', 'never');
    const onError = vi.fn();
    const stop = stream.subscribe({ changed: () => {}, onError });
    // The reader keeps quiet for 30 seconds while the services start.
    await vi.advanceTimersByTimeAsync(31_500);
    expect(onError).toHaveBeenCalled();
    stop();
  });
  it('reads one project journal once for every view and stops with the last view', async () => {
    vi.useFakeTimers();
    const reads: number[] = [];
    mocked.mockImplementation(async (_command, args) => {
      const offset = (args as { offset: number }).offset;
      reads.push(offset);
      return offset === 0
        ? { offset: 10, events: [{ type: 'session.title', payload: { title: 'Shared' } }] }
        : { offset, events: [] };
    });
    const stream = backendStream('project', 'p1');
    const first = vi.fn();
    const stopFirst = stream.subscribe({ changed: first, onError: () => {} });
    await vi.advanceTimersByTimeAsync(0);
    expect(stream.state.hydrating).toBe(false);
    // A view that opens later shares the reader and the state already read.
    expect(backendStream('project', 'p1')).toBe(stream);
    const stopSecond = stream.subscribe({ changed: vi.fn(), onError: () => {} });
    await vi.advanceTimersByTimeAsync(1000);
    expect(reads.filter((offset) => offset === 0)).toHaveLength(1);
    // Idle polls do not re-render.
    expect(first).toHaveBeenCalledTimes(1);
    stopFirst();
    stopSecond();
    const after = reads.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(reads).toHaveLength(after);
    // Reopening continues from the position already read, with the state kept meanwhile.
    expect(backendStream('project', 'p1')).toBe(stream);
    const titled = stream.state;
    const stopAgain = stream.subscribe({ changed: vi.fn(), onError: () => {} });
    expect(stream.state).toBe(titled);
    await vi.advanceTimersByTimeAsync(300);
    expect(reads.slice(after).every((offset) => offset === 10)).toBe(true);
    expect(reads.filter((offset) => offset === 0)).toHaveLength(1);
    stopAgain();
  });
  it('drops the least recently closed readers beyond the dormant limit', async () => {
    vi.useFakeTimers();
    mocked.mockImplementation(async (_command, args) => ({
      offset: (args as { offset: number }).offset + 1,
      events: [],
    }));
    const opened = Array.from({ length: DORMANT_STREAM_LIMIT + 2 }, (_, i) => {
      const stream = backendStream('engine', `dormant-${i}`);
      return { stream, stop: stream.subscribe({ changed: () => {}, onError: () => {} }) };
    });
    await vi.advanceTimersByTimeAsync(0);
    for (const { stop } of opened) stop();
    expect(backendStream('engine', 'dormant-0')).not.toBe(opened[0]!.stream);
    expect(backendStream('engine', 'dormant-1')).not.toBe(opened[1]!.stream);
    expect(backendStream('engine', `dormant-${DORMANT_STREAM_LIMIT + 1}`)).toBe(
      opened.at(-1)!.stream,
    );
  });
  it('keeps a single reader across a quick unsubscribe and resubscribe', async () => {
    vi.useFakeTimers();
    let reads = 0;
    mocked.mockImplementation(async (_command, args) => {
      reads += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { offset: (args as { offset: number }).offset, events: [] };
    });
    const stream = backendStream('project', 'p2');
    stream.subscribe({ changed: () => {}, onError: () => {} })();
    const stop = stream.subscribe({ changed: () => {}, onError: () => {} });
    await vi.advanceTimersByTimeAsync(300);
    const settled = reads;
    // One reader polls every 150 ms here (50 ms read, 100 ms pause); two would double it.
    await vi.advanceTimersByTimeAsync(1500);
    expect(reads - settled).toBeLessThanOrEqual(11);
    stop();
  });
  it('resets stale session state when a retried project runtime rotates runtimeId', async () => {
    vi.useFakeTimers();
    const calls: Array<Record<string, unknown>> = [];
    let poll = 0;
    mocked.mockImplementation(async (_command, args) => {
      calls.push(args as Record<string, unknown>);
      poll += 1;
      if (poll === 1) {
        return {
          runtimeId: 'project-rt-1',
          offset: 480,
          events: [
            {
              type: 'session.start',
              payload: { sessionId: 'sess-dead', provider: 'openai', model: 'gpt-5' },
            },
            { type: 'desktop.disconnected', payload: { message: 'runtime crashed' } },
          ],
          hasMore: false,
          size: 480,
        };
      }
      return {
        runtimeId: 'project-rt-2',
        offset: 96,
        events: [
          {
            type: 'session.start',
            payload: { sessionId: 'sess-fresh', provider: 'openai', model: 'gpt-5' },
          },
        ],
        hasMore: false,
        size: 96,
      };
    });
    const stream = backendStream('project', 'rotated-proj');
    const stop = stream.subscribe({ changed: () => {}, onError: () => {} });
    await vi.advanceTimersByTimeAsync(0);
    expect(stream.state.sessionId).toBe('sess-dead');
    expect(stream.state.connected).toBe(false);

    await vi.advanceTimersByTimeAsync(110);
    expect(calls[1]).toEqual({
      projectId: 'rotated-proj',
      offset: 480,
      runtimeId: 'project-rt-1',
    });
    expect(stream.state.sessionId).toBe('sess-fresh');
    expect(stream.state.connected).toBe(true);
    expect(stream.state.error).toBeFalsy();
    stop();
  });
  it('does not arm a polling timer when onError unsubscribes the last view', async () => {
    vi.useFakeTimers();
    let reads = 0;
    mocked.mockImplementation(async () => {
      reads += 1;
      throw new Error('Fatal host error');
    });
    const stream = backendStream('project', 'fatal-proj');
    let stop!: () => void;
    stop = stream.subscribe({
      changed: () => {},
      onError: () => {
        stop();
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(reads).toBe(1);
  });
});
