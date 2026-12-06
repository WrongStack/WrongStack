import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SessionSummary } from '@wrongstack/contracts/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  containedJsonlPath,
  enrichStubSummaries,
  selectPickerSessions,
} from '../src/boot/tui-session-stub-enrich.js';

let dir: string;

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stub-enrich-'));
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function writeUserInput(ts: string, text: string): string {
  return `${JSON.stringify({ type: 'user_input', ts, content: text })}\n`;
}

async function writeJsonl(relId: string, lines: string[], mtime?: Date): Promise<void> {
  const file = path.join(dir, `${relId}.jsonl`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, lines.join(''));
  if (mtime) await fs.utimes(file, mtime, mtime);
}

function stubSummary(id: string): SessionSummary {
  return {
    id,
    title: '',
    startedAt: '2026-08-21T17:00:42.918Z',
    model: 'test-model',
    provider: 'test',
    tokenTotal: 0,
    lastActivityAt: '2026-08-21T17:00:42.918Z',
  } as SessionSummary;
}

describe('enrichStubSummaries', () => {
  it('derives title, preview, and last activity from a stub session JSONL', async () => {
    const killTime = new Date('2026-08-21T17:30:00.000Z');
    await writeJsonl(
      '2026-08-21/sess_KILLED1',
      [
        `${JSON.stringify({ type: 'session_start', ts: '2026-08-21T17:00:42Z', id: 'x', model: 'm', provider: 'p' })}\n`,
        writeUserInput('2026-08-21T17:00:45Z', 'Fix the flaky\n\n   resume   picker test'),
        `${JSON.stringify({ type: 'llm_request', ts: '2026-08-21T17:00:46Z', model: 'm', messageCount: 1 })}\n`,
        writeUserInput('2026-08-21T17:29:59Z', 'follow-up question'),
      ],
      killTime,
    );

    const out = (await enrichStubSummaries([stubSummary('2026-08-21/sess_KILLED1')], dir))[0]!;
    expect(out.title).toBe('Fix the flaky resume picker test');
    expect(out.lastUserMessage).toBe('follow-up question');
    expect(out.lastActivityAt).toBe(killTime.toISOString());
  });

  it('leaves non-stub summaries untouched', async () => {
    const complete = {
      ...stubSummary('2026-08-21/sess_DONE'),
      title: 'Existing title',
      endedAt: '2026-08-21T18:00:00.000Z',
    } as SessionSummary;
    const [out] = await enrichStubSummaries([complete], dir);
    expect(out).toBe(complete);
  });

  it('returns the stub unchanged when the transcript file is missing', async () => {
    const stub = stubSummary('2026-08-21/sess_MISSING');
    const [out] = await enrichStubSummaries([stub], dir);
    expect(out).toEqual(stub);
  });

  it('skips a truncated trailing line at the slice boundary without failing', async () => {
    await writeJsonl('2026-08-21/sess_TRUNC', [
      writeUserInput('2026-08-21T17:00:45Z', 'hello world'),
      '{"type":"user_input","ts":"2026-08-21T17:',
    ]);
    const out = (await enrichStubSummaries([stubSummary('2026-08-21/sess_TRUNC')], dir))[0]!;
    expect(out.title).toBe('hello world');
  });

  it('rejects session ids that escape the sessions directory', () => {
    expect(containedJsonlPath(dir, '../../../etc/passwd')).toBeUndefined();
    // An absolute-id escape on the *host* OS: path.resolve treats `/x` as
    // absolute on POSIX and as a drive-rooted path on Windows; either way it
    // must not resolve inside the sessions directory.
    const hostAbsolute = path.resolve(path.sep, 'etc', 'passwd');
    expect(containedJsonlPath(dir, hostAbsolute)).toBeUndefined();
    // Well-formed shard-relative ids still resolve.
    expect(containedJsonlPath(dir, '2026-08-21/sess_OK')).toMatch(/sess_OK\.jsonl$/);
  });

  it('does not enrich a stub when its id escapes the sessions directory', async () => {
    const stub = stubSummary('../../../etc/passwd');
    const [out] = await enrichStubSummaries([stub], dir);
    expect(out).toEqual(stub);
  });

  it('strips control characters and ANSI escapes from derived title/preview', async () => {
    // Single event with embedded C0 + ANSI so the title reflects the stripped
    // event content faithfully; a second event drives the preview path.
    await writeJsonl('2026-08-21/sess_CTRL', [
      writeUserInput('2026-08-21T17:00:45Z', '\u0000\u001b[31mhello\u001b[0m\u0007 world'),
      writeUserInput('2026-08-21T17:00:50Z', 'follow-up \u0002text'),
    ]);
    const out = (await enrichStubSummaries([stubSummary('2026-08-21/sess_CTRL')], dir))[0]!;
    expect(out.title).toBe('hello world');
    expect(out.lastUserMessage).toBe('follow-up text');
  });

  it('never cuts an emoji in half when the 80-char title cap lands between its surrogates', async () => {
    // MAX_TITLE_CHARS is 80 -> slice(0, 79): the emoji's high half sits at index 78.
    const text = `${'a'.repeat(78)}😀 and some more text`;
    await writeJsonl('2026-08-21/sess_EMOJI', [
      writeUserInput('2026-08-21T17:00:45Z', text),
      writeUserInput('2026-08-21T17:00:50Z', text),
    ]);
    const out = (await enrichStubSummaries([stubSummary('2026-08-21/sess_EMOJI')], dir))[0]!;
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    expect(out.title).not.toMatch(lone);
    expect(out.lastUserMessage).not.toMatch(lone);
    expect(out.title).toBe(`${'a'.repeat(78)}…`);
  });

  it('selectPickerSessions enriches a pool then re-sorts most-recent-first', async () => {
    // Stale-order stub (old startedAt) but real mtime is today → must rank #1.
    await writeJsonl(
      '2026-08-21/sess_KILLED',
      [writeUserInput('2026-08-21T17:00:45Z', 'Recover my work please')],
      new Date('2026-08-21T17:30:00.000Z'),
    );
    // Healthy session with endedAt 16:00Z — fresh but older than the killed mtime.
    const healthy = {
      ...stubSummary('2026-08-21/sess_HEALTHY'),
      title: 'Healthy session',
      endedAt: '2026-08-21T16:00:00.000Z',
      startedAt: '2026-08-21T15:50:00.000Z',
    } as SessionSummary;
    const pool = [healthy, stubSummary('2026-08-21/sess_KILLED')];
    const selected = await selectPickerSessions(async () => pool, dir, 10);
    expect(selected.map((s) => s.id)).toEqual([
      '2026-08-21/sess_KILLED',
      '2026-08-21/sess_HEALTHY',
    ]);
    expect(selected[0]?.title).toBe('Recover my work please');
  });

  it('drops sessions nothing ever happened in, and keeps crashed ones that look empty', async () => {
    // Every launch opens a session and most are abandoned before a prompt, so
    // the raw listing is mostly shells. They pushed the sessions worth resuming
    // off the end of the picker's window.
    await writeJsonl(
      '2026-08-22/sess_CRASHED',
      [writeUserInput('2026-08-22T10:00:00Z', 'half-finished refactor')],
      new Date('2026-08-22T10:05:00.000Z'),
    );
    const empty = stubSummary('2026-08-22/sess_EMPTY');
    const busy = {
      ...stubSummary('2026-08-22/sess_BUSY'),
      title: 'Real work',
      messageCount: 12,
    } as SessionSummary;
    // Counters all zero AND no title: indistinguishable from an empty shell
    // until enrichment reads its journal. This is the case a naive
    // `messageCount > 0` filter would hide — and it is the one users most want.
    const crashed = stubSummary('2026-08-22/sess_CRASHED');

    const selected = await selectPickerSessions(async () => [empty, busy, crashed], dir, 10);

    expect(selected.map((s) => s.id)).toEqual(['2026-08-22/sess_CRASHED', '2026-08-22/sess_BUSY']);
  });

  it('fills the window with real sessions instead of returning holes', async () => {
    // The filter runs BEFORE the slice. Filtering afterwards would return
    // `limit` rows of which most are empty, then drop them — a picker showing
    // one session when ten exist.
    const pool = [
      stubSummary('2026-08-23/sess_E1'),
      stubSummary('2026-08-23/sess_E2'),
      { ...stubSummary('2026-08-23/sess_R1'), title: 'one', messageCount: 3 } as SessionSummary,
      stubSummary('2026-08-23/sess_E3'),
      { ...stubSummary('2026-08-23/sess_R2'), title: 'two', messageCount: 4 } as SessionSummary,
    ];

    const selected = await selectPickerSessions(async () => pool, dir, 2);

    expect(selected).toHaveLength(2);
    expect(selected.every((s) => s.title)).toBe(true);
  });
  it('never fetches a smaller pool than the picker asked for', async () => {
    // The over-fetch ceiling used to be a flat `Math.min(200, limit * 3)`,
    // which CLAMPED the pool below `limit` the moment the picker asked for
    // more than 200 — so raising the picker's own limit changed nothing and
    // older sessions stayed unreachable.
    const asked: number[] = [];
    const storeList = async (poolLimit: number) => {
      asked.push(poolLimit);
      return [] as SessionSummary[];
    };

    await selectPickerSessions(storeList, dir, 20);
    await selectPickerSessions(storeList, dir, 500);
    await selectPickerSessions(storeList, dir, 5000);

    expect(asked[0]).toBe(60);
    for (const [index, limit] of [20, 500, 5000].entries()) {
      expect(asked[index]).toBeGreaterThanOrEqual(limit);
    }
  });

  it('returns every session in the pool when the limit allows it', async () => {
    const pool = Array.from(
      { length: 300 },
      (_unused, i) =>
        ({
          ...stubSummary(`2026-08-24/sess_R${String(i).padStart(3, '0')}`),
          title: `session ${i}`,
          messageCount: 2,
        }) as SessionSummary,
    );

    const selected = await selectPickerSessions(async () => pool, dir, 500);

    // 300, not the old 20-row page and not the old 200-row pool ceiling.
    expect(selected).toHaveLength(300);
  });

  it('bounds how many stub transcripts it opens at once', async () => {
    // A flat `Promise.all` over the pool opened two handles per stub — at a
    // 1500-row ceiling that is an EMFILE on Windows, not a fast picker.
    const ids: string[] = [];
    for (let i = 0; i < 40; i++) {
      const id = `2026-08-25/sess_C${String(i).padStart(3, '0')}`;
      ids.push(id);
      await writeJsonl(id, [writeUserInput('2026-08-25T10:00:00Z', `crashed ${i}`)]);
    }

    const enriched = await enrichStubSummaries(ids.map(stubSummary), dir);

    // Every stub still recovered its title from the transcript — the bounded
    // fan-out changes the pacing, never the result.
    expect(enriched).toHaveLength(40);
    expect(enriched.every((s) => s.title.startsWith('crashed '))).toBe(true);
    // Order is preserved: results are written back by index, not by completion.
    expect(enriched.map((s) => s.id)).toEqual(ids);
  });

  it('recovers lastUserMessage when the only user_input is on line 1 followed by other events (F131)', async () => {
    const id = '2026-08-25/sess_single_turn_F131';
    await writeJsonl(id, [
      writeUserInput('2026-08-25T10:00:00Z', 'first and only prompt'),
      JSON.stringify({
        type: 'assistant_output',
        ts: '2026-08-25T10:00:05Z',
        content: 'working on it',
      }),
    ]);

    const [enriched] = await enrichStubSummaries([stubSummary(id)], dir);
    expect(enriched?.title).toBe('first and only prompt');
    expect(enriched?.lastUserMessage).toBe('first and only prompt');
  });
});
