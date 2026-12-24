/**
 * F3308: a startup index run that could not reach the project server recorded
 * its connection error as a failed index build. The read tools refuse on
 * `lastError` before they contact the server, so one slow server start turned
 * codebase search off until an edit or a manual reindex.
 *
 * The real client runs here against a socket that never answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ connects: 0, dispatch: vi.fn() }));

vi.mock('node:net', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:net')>()),
  createConnection: () => {
    h.connects += 1;
    const socket = { destroyed: false, on: () => socket, write: () => true, destroy: () => socket };
    return socket as never;
  },
}));
vi.mock('../src/project-server-launch.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/project-server-launch.js')>()),
  spawnDetachedServer: () => undefined,
}));
vi.mock('../src/index-worker-rpc.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/index-worker-rpc.js')>()),
  dispatchIndexOp: h.dispatch,
}));

const { ProjectServerConnection } = await import('../src/project-server-frames-support.js');
const { getIndexState, resetIndexStateForTesting, runStartupIndex } = await import(
  '../src/background-indexer.js'
);

const ROOT = '/tmp/startup-index-server-unreachable';
const DONE = { symbolsIndexed: 1, filesIndexed: 1, durationMs: 1 };

/** One operation through the real client; no server ever says hello. */
function unanswered(): Promise<unknown> {
  const connection = new ProjectServerConnection(ROOT, undefined, 'fake-endpoint');
  return connection.call('index', { projectRoot: ROOT }, { timeoutMs: 120_000 });
}

beforeEach(() => {
  vi.useFakeTimers();
  h.connects = 0;
  h.dispatch.mockReset();
  resetIndexStateForTesting();
});
afterEach(() => {
  resetIndexStateForTesting();
  vi.useRealTimers();
});

describe('startup index without a reachable server', () => {
  it('reports the failure to its caller but not as a failed index build', async () => {
    h.dispatch.mockImplementation(unanswered);
    const outcome = runStartupIndex({ projectRoot: ROOT }).catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await outcome).toBe('codebase-index server handshake timed out');
    expect(h.connects).toBeGreaterThan(1);
    expect(getIndexState()).toMatchObject({ lastError: null, indexing: false });
  });

  it('runs again when asked to wait for the server', async () => {
    h.dispatch.mockImplementationOnce(unanswered).mockResolvedValue(DONE);
    const outcome = runStartupIndex({ projectRoot: ROOT, waitForServer: true });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await outcome).toEqual(DONE);
    expect(h.dispatch).toHaveBeenCalledTimes(2);
  });

  it('gives up after a bounded number of runs', async () => {
    h.dispatch.mockImplementation(unanswered);
    const outcome = runStartupIndex({ projectRoot: ROOT, waitForServer: true }).catch(
      (error: Error) => error.message,
    );
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await outcome).toBe('codebase-index server handshake timed out');
    expect(h.dispatch).toHaveBeenCalledTimes(3);
  });

  it('stops waiting when the session ends', async () => {
    h.dispatch.mockImplementation(unanswered);
    const session = new AbortController();
    const outcome = runStartupIndex({
      projectRoot: ROOT,
      waitForServer: true,
      signal: session.signal,
    }).catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(11_000);
    session.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(await outcome).toBe('codebase-index server handshake timed out');
    expect(h.dispatch).toHaveBeenCalledTimes(1);
  });

  it('still records a real build failure, without running it again', async () => {
    h.dispatch.mockRejectedValue(new Error('parser crashed'));
    await expect(runStartupIndex({ projectRoot: ROOT, waitForServer: true })).rejects.toThrow(
      'parser crashed',
    );
    expect(h.dispatch).toHaveBeenCalledTimes(1);
    expect(getIndexState().lastError).toBe('parser crashed');
  });
});
