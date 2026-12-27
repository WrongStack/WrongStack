import type { SessionEvent } from '@wrongstack/contracts/types/session';
import { describe, expect, it } from 'vitest';
import { DefaultSessionReader } from '../../src/storage/session-reader.js';
import { matchesSessionFilter } from '../../src/storage/session-summary.js';

// Covers the across-all-sessions search filters, the search limit cutoff, the
// export include-flag branches, the invalid-regex throw, and the eventText /
// contentToString branches for event/content-block types the main suite skips.

const ts = '2026-01-01T00:00:00.000Z';

interface FakeSummary {
  id: string;
  title: string;
  startedAt: string;
  provider: string;
  model: string;
  tokenTotal: number;
}

function makeReader(summaries: FakeSummary[], eventsById: Record<string, SessionEvent[]>) {
  const store = {
    list: async (limit = 20) => summaries.slice(0, limit),
    load: async (id: string) => ({
      metadata: { id, startedAt: ts, model: 'm', provider: 'p' },
      events: eventsById[id] ?? [],
      messages: [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      toolCallEnds: [],
    }),
  };
  return new DefaultSessionReader({ store: store as never });
}

describe('session-reader — extra coverage', () => {
  it('filters older sessions before limiting query results and search candidates', async () => {
    const summaries = Array.from({ length: 1002 }, (_, index) => ({
      id: String(index),
      title: 'test',
      startedAt: ts,
      model: 'm',
      tokenTotal: 1,
      provider: index >= 1000 ? 'rare' : 'common',
    }));
    const reader = makeReader(summaries, {
      '1000': [{ type: 'user_input', ts, content: 'hello' }],
    });
    const filter = { provider: 'rare', limit: 1 };
    expect((await reader.query(filter)).map((s) => s.id)).toEqual(['1000']);
    expect(
      (await reader.search({ query: 'hello' }, undefined, filter)).map((h) => h.sessionId),
    ).toEqual(['1000']);
    expect(await reader.query()).toHaveLength(1002);
    expect(await reader.query({ limit: 0 })).toEqual([]);
  });

  // Round-51 bug-hunter regression: the reader's inline title filter used
  // toLowerCase() while the canonical matchesSessionFilter uses
  // toLocaleLowerCase(). 'İ' (U+0130) is the one code point below U+2000 where
  // those differ, so the SAME query returned different rows depending on
  // whether the store exposed listFiltered. Both inline filters now delegate
  // to the canonical matcher, so this pins that they cannot drift again.
  it('title folding matches the canonical matcher for a decomposed İ needle', async () => {
    const reader = makeReader(
      [
        {
          id: 'dotted',
          title: 'İstanbul deploy notes',
          startedAt: '2026-02-01T00:00:00Z',
          provider: 'anthropic',
          model: 'opus',
          tokenTotal: 500,
        },
      ],
      {
        dotted: [
          { type: 'user_input', ts, content: 'run the deploy' },
          {
            type: 'llm_response',
            ts,
            content: [{ type: 'text', text: 'deploying' }],
            stopReason: 'end_turn',
            usage: { input: 0, output: 0 },
          },
        ],
      },
    );

    // 'i' + U+0307 — the decomposed form that IME composition and
    // cross-platform copy/paste produce.
    const decomposed = 'i̇stanbul';
    const hits = await reader.search({ query: '' }, undefined, {
      titleContains: decomposed,
    });
    const keep = matchesSessionFilter(
      {
        title: 'İstanbul deploy notes',
        startedAt: '2026-02-01T00:00:00Z',
        provider: 'anthropic',
        model: 'opus',
        tokenTotal: 500,
      } as never,
      { titleContains: decomposed },
    );

    // The reader must agree with the canonical matcher, whichever it is.
    expect(hits.length > 0).toBe(keep);
  });

  it('applies sessionQuery filters when searching across all sessions', async () => {
    const summaries: FakeSummary[] = [
      {
        id: 'keep',
        title: 'Keep me',
        startedAt: '2026-02-01T00:00:00Z',
        provider: 'anthropic',
        model: 'opus',
        tokenTotal: 500,
      },
      {
        id: 'old',
        title: 'old',
        startedAt: '2025-01-01T00:00:00Z',
        provider: 'anthropic',
        model: 'opus',
        tokenTotal: 500,
      },
      {
        id: 'future',
        title: 'future',
        startedAt: '2027-01-01T00:00:00Z',
        provider: 'anthropic',
        model: 'opus',
        tokenTotal: 500,
      },
      {
        id: 'wrongprov',
        title: 'wrongprov',
        startedAt: '2026-02-01T00:00:00Z',
        provider: 'openai',
        model: 'opus',
        tokenTotal: 500,
      },
      {
        id: 'wrongmodel',
        title: 'wrongmodel',
        startedAt: '2026-02-01T00:00:00Z',
        provider: 'anthropic',
        model: 'planner',
        tokenTotal: 500,
      },
      {
        id: 'lowtok',
        title: 'lowtok',
        startedAt: '2026-02-01T00:00:00Z',
        provider: 'anthropic',
        model: 'opus',
        tokenTotal: 1,
      },
      {
        id: 'wrongtitle',
        title: 'nope',
        startedAt: '2026-02-01T00:00:00Z',
        provider: 'anthropic',
        model: 'opus',
        tokenTotal: 500,
      },
    ];
    const ev = (): SessionEvent[] => [
      { type: 'user_input', ts, content: 'needle here' } as SessionEvent,
    ];
    const eventsById = Object.fromEntries(summaries.map((s) => [s.id, ev()]));
    const reader = makeReader(summaries, eventsById);
    const hits = await reader.search({ query: 'needle' }, undefined, {
      since: '2026-01-01T00:00:00Z',
      until: '2026-12-31T00:00:00Z',
      provider: 'anthropic',
      model: 'opus',
      minTokens: 100,
      titleContains: 'keep',
    });
    expect(hits.map((h) => h.sessionId)).toEqual(['keep']);
  });

  it('stops collecting hits once the limit is reached', async () => {
    const events: SessionEvent[] = Array.from(
      { length: 10 },
      () => ({ type: 'user_input', ts, content: 'match' }) as SessionEvent,
    );
    const reader = makeReader(
      [{ id: 's', title: 't', startedAt: ts, provider: 'p', model: 'm', tokenTotal: 0 }],
      { s: events },
    );
    const hits = await reader.search({ query: 'match', limit: 3 }, 's');
    expect(hits).toHaveLength(3);
  });

  it('throws on an invalid search regex', async () => {
    const reader = makeReader(
      [{ id: 's', title: 't', startedAt: ts, provider: 'p', model: 'm', tokenTotal: 0 }],
      { s: [] },
    );
    await expect(reader.search({ query: '(unclosed', regex: true }, 's')).rejects.toThrow(
      /Invalid search regex/,
    );
  });

  it('export honors includeTools:false and includeDiagnostics:false', async () => {
    const events: SessionEvent[] = [
      { type: 'user_input', ts, content: 'hello' } as SessionEvent,
      { type: 'tool_use', ts, id: 'x', name: 'bash', input: { cmd: 'ls' } } as SessionEvent,
      { type: 'error', ts, phase: 'tool', message: 'boom' } as SessionEvent,
    ];
    const reader = makeReader(
      [{ id: 's', title: 't', startedAt: ts, provider: 'p', model: 'm', tokenTotal: 0 }],
      { s: events },
    );
    const md = await reader.export('s', {
      format: 'json',
      includeTools: false,
      includeDiagnostics: false,
    });
    expect(md).not.toContain('bash');
    expect(md).not.toContain('boom');
    expect(md).toContain('hello');
  });

  it('extracts searchable text from every event and content-block type', async () => {
    const events: SessionEvent[] = [
      { type: 'tool_use', ts, id: '1', name: 'grepNEEDLE', input: {} } as SessionEvent,
      { type: 'tool_result', ts, id: '1', content: 'resultNEEDLE' } as SessionEvent,
      { type: 'error', ts, phase: 'phaseNEEDLE', message: 'm' } as SessionEvent,
      { type: 'session_start', ts, id: 's', model: 'modelNEEDLE', provider: 'p' } as SessionEvent,
      { type: 'task_created', ts, taskId: 't', title: 'taskNEEDLE' } as SessionEvent,
      { type: 'task_failed', ts, taskId: 't', title: 'tf', error: 'failNEEDLE' } as SessionEvent,
      { type: 'skill_activated', ts, skillName: 'skillNEEDLE' } as SessionEvent,
      {
        type: 'llm_response',
        ts,
        content: [
          { type: 'text', text: 'textNEEDLE' },
          { type: 'tool_use', id: 'a', name: 'blockNEEDLE', input: {} },
          { type: 'tool_result', tool_use_id: 'a', content: 'tcNEEDLE' },
          { type: 'thinking', thinking: 'ignored block type' },
        ],
        usage: { input: 0, output: 0 },
      } as never as SessionEvent,
    ];
    const reader = makeReader(
      [{ id: 's', title: 't', startedAt: ts, provider: 'p', model: 'm', tokenTotal: 0 }],
      { s: events },
    );
    const hits = await reader.search({ query: 'NEEDLE', caseInsensitive: false, limit: 100 }, 's');
    expect(hits.length).toBeGreaterThanOrEqual(7);
  });

  it('renders tool_call_start in markdown and text exports', async () => {
    const events: SessionEvent[] = [
      { type: 'user_input', ts, content: 'export test' } as SessionEvent,
      {
        type: 'tool_call_start',
        ts,
        id: 'call_1',
        name: 'read_file',
        input: { path: 'a.txt' },
      } as SessionEvent,
      { type: 'tool_result', ts, id: 'call_1', content: 'file content' } as SessionEvent,
    ];
    const reader = makeReader(
      [{ id: 's', title: 't', startedAt: ts, provider: 'p', model: 'm', tokenTotal: 0 }],
      { s: events },
    );
    const md = await reader.export('s', { format: 'markdown' });
    expect(md).toContain('### Tool call: `read_file`');
    expect(md).toContain('a.txt');

    const txt = await reader.export('s', { format: 'text' });
    expect(txt).toContain('TOOL_USE read_file');
    expect(txt).toContain('a.txt');
  });
});
