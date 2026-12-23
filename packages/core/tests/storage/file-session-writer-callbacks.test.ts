import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { EventBus } from '@wrongstack/contracts/kernel/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SecretScrubber, SessionEvent } from '../../src/index.js';
import { FileSessionWriter } from '../../src/storage/file-session-writer.js';
import { makeMeta, mockHandle, now, STARTED_AT, TEST_ID } from './file-session-writer-fixture.js';

describe('FileSessionWriter', () => {
  let handle: ReturnType<typeof mockHandle>;
  let writer: FileSessionWriter;
  let events: { emit: ReturnType<typeof vi.fn> };
  let capturedWrites: string[];

  beforeEach(() => {
    handle = mockHandle();
    events = { emit: vi.fn() };
    capturedWrites = [];

    // Make appendFile capture the written data
    handle.appendFile.mockImplementation(async (data: string) => {
      capturedWrites.push(data);
    });

    writer = new FileSessionWriter(
      TEST_ID,
      handle as any,
      STARTED_AT,
      makeMeta(),
      events as unknown as EventBus,
      { filePath: '/tmp/test.jsonl' },
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
  });
  // ── Scrubber integration ─────────────────────────────────────────────

  it('uses secret scrubber when provided', async () => {
    const scrubber: SecretScrubber = {
      scrub: vi.fn((s: string) => s.replace(/SECRET/g, '***REDACTED***')),
      scrubObject: <T>(obj: T): T => obj,
    };

    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      secretScrubber: scrubber,
    });

    await w.append({
      type: 'user_input',
      ts: now(),
      content: 'My API key is SECRET',
    } as SessionEvent);

    await w.close();
    expect(scrubber.scrub).toHaveBeenCalled();
    expect(capturedWrites.join('')).toContain('***REDACTED***');
  });

  it('scrubs llm_response content via scrubObject', async () => {
    const scrubber: SecretScrubber = {
      scrub: vi.fn((s: string) => s),
      scrubObject: <T>(obj: T): T => obj,
    };

    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      secretScrubber: scrubber,
    });

    vi.spyOn(scrubber, 'scrubObject');
    await w.append({
      type: 'llm_response',
      ts: now(),
      content: [{ type: 'text', text: 'response text' }],
      usage: { input: 10, output: 20 },
    } as SessionEvent);

    expect(scrubber.scrubObject).toHaveBeenCalled();
  });

  // ── onAppend / onAppendBatch callbacks ───────────────────────────────

  it('append fires onAppend callback once per event with scrubbed value', async () => {
    const onAppend = vi.fn();
    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      onAppend,
    });

    await w.append({ type: 'user_input', ts: now(), content: 'hello' } as SessionEvent);

    expect(onAppend).toHaveBeenCalledTimes(1);
    const event = onAppend.mock.calls[0]?.[0];
    expect(event).toHaveProperty('type', 'user_input');
    expect(event).toHaveProperty('content');
    // Event is scrubbed before the callback fires
    expect(event.content).toBe('hello');
  });

  it('appendBatch fires onAppendBatch callback once with scrubbed events', async () => {
    const onAppendBatch = vi.fn();
    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      onAppendBatch,
    });

    const batch: SessionEvent[] = [
      { type: 'user_input', ts: now(), content: 'first' } as SessionEvent,
      { type: 'user_input', ts: now(), content: 'second' } as SessionEvent,
    ];
    await w.appendBatch(batch);

    expect(onAppendBatch).toHaveBeenCalledTimes(1);
    const events = onAppendBatch.mock.calls[0]?.[0];
    expect(events).toHaveLength(2);
    expect(events[0]).toHaveProperty('content', 'first');
    expect(events[1]).toHaveProperty('content', 'second');
  });

  it('does not break when onAppend callback throws', async () => {
    const onAppend = vi.fn().mockImplementation(() => {
      throw new Error('callback error');
    });
    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      onAppend,
    });

    // Should not throw despite callback failure
    await expect(
      w.append({ type: 'user_input', ts: now(), content: 'hello' } as SessionEvent),
    ).resolves.toBeUndefined();
    expect(onAppend).toHaveBeenCalledTimes(1);
  });

  it('does not break when onAppendBatch callback throws', async () => {
    const onAppendBatch = vi.fn().mockImplementation(() => {
      throw new Error('batch callback error');
    });
    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      onAppendBatch,
    });

    await expect(
      w.appendBatch([{ type: 'user_input', ts: now(), content: 'hi' } as SessionEvent]),
    ).resolves.toBeUndefined();
    expect(onAppendBatch).toHaveBeenCalledTimes(1);
  });

  it('recordFileChange fires onAppend callback for file_snapshot event with active prompt', async () => {
    const onAppend = vi.fn();
    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      onAppend,
    });

    // writeCheckpoint sets activePromptIndex so recordFileChange takes
    // the normal (non-pending) path that constructs a file_snapshot event
    // and fires the onAppend callback via bufferSynchronousEvent.
    await w.writeCheckpoint(0, 'test prompt');

    w.recordFileChange({
      path: '/project/src/index.ts',
      action: 'modified',
      before: 'old',
      after: 'new',
    });

    // writeCheckpoint(0) fires onAppend once for the checkpoint event,
    // then recordFileChange fires it again for file_snapshot.
    expect(onAppend).toHaveBeenCalledTimes(2);
    const event = onAppend.mock.calls[1]?.[0];
    expect(event).toHaveProperty('type', 'file_snapshot');
    expect(event.files).toHaveLength(1);
  });

  it('recordFileChange does not fire onAppend before first checkpoint (pending path)', () => {
    const onAppend = vi.fn();
    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      onAppend,
    });

    // activePromptIndex is null — recordFileChange buffers the change
    // without constructing a SessionEvent, so onAppend must not fire.
    w.recordFileChange({
      path: '/project/src/index.ts',
      action: 'modified',
      before: 'old',
      after: 'new',
    });

    expect(onAppend).toHaveBeenCalledTimes(0);
  });

  it('recordFileObservation fires onAppend callback for file_observation event', () => {
    const onAppend = vi.fn();
    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      onAppend,
    });

    w.recordFileObservation({
      path: '/project/src/index.ts',
      hash: 'a'.repeat(64),
      mtimeMs: 1234567890,
      source: 'write',
    });

    expect(onAppend).toHaveBeenCalledTimes(1);
    const event = onAppend.mock.calls[0]?.[0];
    expect(event).toHaveProperty('type', 'file_observation');
    expect(event).toHaveProperty('path', '/project/src/index.ts');
  });

  it('scrubs every synchronous event before it reaches the buffer', async () => {
    const scrubber: SecretScrubber = {
      scrub: vi.fn((value: string) => value.replace('SECRET', '***')),
      scrubObject: <T>(value: T): T => value,
    };
    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: '/tmp/test.jsonl',
      secretScrubber: scrubber,
    });

    (w as any).bufferSynchronousEvent({
      type: 'user_input',
      ts: now(),
      content: 'SECRET',
    } as SessionEvent);

    expect(scrubber.scrub).toHaveBeenCalledWith('SECRET');
    // user_input is critical: the scrubbed event no longer waits in the
    // in-memory buffer — it is flushed straight to the write chain (async,
    // fire-and-forget from the sync callback), so the scrubbed content
    // becomes visible in the captured disk writes a microtask later.
    await vi.waitFor(() => {
      expect(capturedWrites.join('\n')).toContain('"content":"***"');
    });
  });

  it('reopens after any recognized closed-handle error', async () => {
    const closed = Object.assign(new Error('closed resource'), { code: 'ERR_CLOSED_RESOURCE' });
    handle.appendFile.mockRejectedValueOnce(closed);
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'wstack-writer-'));
    const realPath = path.join(dir, 'session.jsonl');
    const w = new FileSessionWriter(TEST_ID, handle as any, STARTED_AT, makeMeta(), undefined, {
      filePath: realPath,
    });
    try {
      await w.append({ type: 'user_input', ts: now(), content: 'hello' } as SessionEvent);
      await w.flush();

      expect(await fsp.readFile(realPath, 'utf8')).toContain('hello');
    } finally {
      await w.close().catch(() => undefined);
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  // ── pendingToolUses tracking ─────────────────────────────────────────

  it('pendingToolUses returns open tool use IDs', () => {
    expect(writer.pendingToolUses).toEqual([]);
  });

  // ── manifestFile construction ────────────────────────────────────────

  it('constructs manifestFile from opts.dir and session id', () => {
    const w = new FileSessionWriter(
      '2026-01-01/sess_abc',
      handle as any,
      STARTED_AT,
      makeMeta(),
      undefined,
      { dir: '/tmp/sessions/2026-01-01' },
    );
    const expected = path.join('/tmp/sessions/2026-01-01', 'sess_abc.summary.json');
    expect((w as any).manifestFile).toBe(expected);
  });

  // ── Edge: non-critical appends handle flush failures gracefully (best-effort) ──

  it('non-critical appends handle flush errors gracefully (best-effort contract)', async () => {
    const errHandle = mockHandle();
    errHandle.appendFile.mockRejectedValue(new Error('disk full'));

    const w = new FileSessionWriter(
      TEST_ID,
      errHandle as any,
      STARTED_AT,
      makeMeta(),
      { emit: vi.fn() } as unknown as EventBus,
      { filePath: '/tmp/test.jsonl' },
    );

    // Non-critical events (tool_result) use best-effort: flush errors are silently
    // swallowed so the agent loop is not aborted by audit-only failures.
    // Critical events (user_input/llm_response/checkpoint) propagate errors — see
    // session-writer-critical-append-proof.test.ts for that regression coverage.
    for (let i = 0; i < 50; i++) {
      // Best-effort means the append RESOLVES despite the rejecting handle.
      await expect(
        w.append({
          type: 'tool_result',
          ts: now(),
          id: `tu-${i}`,
          content: `ok${i}`,
          isError: false,
        } as SessionEvent),
      ).resolves.toBeUndefined();
    }

    // The flush error is caught and logged — no unhandled rejection
    await new Promise((r) => setTimeout(r, 200));

    // The failing write must actually have been ATTEMPTED. Without this, a
    // writer that dropped every non-critical event on the floor would satisfy
    // "appends do not throw" just as well — and that is the opposite of
    // best-effort.
    expect(errHandle.appendFile).toHaveBeenCalled();
    // Close the writer (but mock will still reject; we catch at the test level)
    try {
      await w.close();
    } catch {
      // Suppress close errors — we're testing flush error handling, not close
    }
  });

  it('preserves metadataDirty when an event is appended during an in-flight metadata checkpoint and after restoreRedo', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'wstack-f911-'));
    try {
      const filePath = path.join(dir, 'session.jsonl');
      const realHandle = await fsp.open(filePath, 'a', 0o600);
      let resolveEntered!: () => void;
      const entered = new Promise<void>((r) => {
        resolveEntered = r;
      });
      let releaseSink!: () => void;
      const sinkBarrier = new Promise<void>((r) => {
        releaseSink = r;
      });
      const counts: Array<number | undefined> = [];

      const w = new FileSessionWriter(
        TEST_ID,
        realHandle as never,
        STARTED_AT,
        makeMeta(),
        undefined,
        {
          dir,
          filePath,
          metadataCheckpointMs: 0,
          onMetadataCheckpoint: async (summary) => {
            counts.push(summary.toolCallCount);
            if (counts.length === 1) {
              resolveEntered();
              await sinkBarrier;
            }
          },
        },
      );

      await w.writeCheckpoint(0, 'p0');
      await w.append({
        type: 'tool_call_start',
        ts: now(),
        id: 'tc-1',
        name: 'read_file',
        input: {},
      } as SessionEvent);

      const cp1 = (
        w as unknown as { runMetadataCheckpoint: () => Promise<void> }
      ).runMetadataCheckpoint();
      await entered;

      await w.writeCheckpoint(1, 'p1');
      await w.append({
        type: 'tool_call_start',
        ts: now(),
        id: 'tc-2',
        name: 'write_file',
        input: {},
      } as SessionEvent);

      releaseSink();
      await cp1;

      expect((w as unknown as { metadataDirty: boolean }).metadataDirty).toBe(true);
      await (
        w as unknown as { runMetadataCheckpoint: () => Promise<void> }
      ).runMetadataCheckpoint();
      expect(counts).toEqual([1, 2]);

      await w.truncateToCheckpoint(1);
      await (
        w as unknown as { runMetadataCheckpoint: () => Promise<void> }
      ).runMetadataCheckpoint();
      expect(counts.at(-1)).toBe(1);

      expect(await w.restoreRedo()).toBeGreaterThan(0);
      expect((w as unknown as { metadataDirty: boolean }).metadataDirty).toBe(true);
      await (
        w as unknown as { runMetadataCheckpoint: () => Promise<void> }
      ).runMetadataCheckpoint();
      expect(counts.at(-1)).toBe(2);

      await w.close();
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it('clearSession before first append marks initPromise settled so resumed session does not emit stale session_resumed (F940)', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'wstack-f940-'));
    try {
      const filePath = path.join(dir, 'session.jsonl');
      const realHandle = await fsp.open(filePath, 'a', 0o600);
      const w = new FileSessionWriter(
        TEST_ID,
        realHandle as never,
        STARTED_AT,
        makeMeta(),
        undefined,
        {
          filePath,
          resumed: true,
          metadataCheckpointMs: 0,
        },
      );
      await w.clearSession();
      await w.append({ type: 'user_input', ts: now(), content: 'after clear' } as SessionEvent);
      await w.close();

      const types = (await fsp.readFile(filePath, 'utf8'))
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line).type);
      expect(types).toEqual(['session_start', 'user_input']);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });
});
