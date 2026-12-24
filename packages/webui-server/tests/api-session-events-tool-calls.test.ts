/**
 * F3301: the watch stream (`GET /api/sessions/:id/events`) must name every tool
 * call and settle it in place.
 *
 * At `session.auditLevel: minimal` the journal has no `tool_call_start` line:
 * the call exists only as a block inside `llm_response`, and its result is a
 * bare `tool_result`. Same contract as HQ's `mapSessionEventToEntries`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const journal = vi.hoisted(() => ({ events: [] as Record<string, unknown>[] }));

vi.mock('@wrongstack/core/storage', () => ({
  getSessionRegistry: () => ({
    get: async () => ({ projectRoot: process.cwd(), projectName: 'demo', status: 'active' }),
  }),
  DefaultSessionStore: class {},
  DefaultSessionReader: class {
    async *replay() {
      yield* journal.events;
    }
  },
}));

const { handleApiSessionEvents } = await import(
  '../src/server/http-server/api-session-events-handler.js'
);

async function watch(limit = 200): Promise<Record<string, unknown>[]> {
  let body = '';
  const res = {
    writeHead: () => res,
    end: (chunk: string) => {
      body = chunk;
    },
  };
  await handleApiSessionEvents(res as never, '/global', 's1', limit);
  return (JSON.parse(body) as { entries: Record<string, unknown>[] }).entries;
}

const at = (second: number) => `2026-12-24T00:00:0${second}.000Z`;
const call = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input });

beforeEach(() => {
  journal.events = [];
});

describe('session watch tool calls', () => {
  it('names a call that the journal records only inside llm_response', async () => {
    journal.events = [
      { type: 'user_input', ts: at(0), content: 'read it' },
      {
        type: 'llm_response',
        ts: at(1),
        content: [{ type: 'text', text: 'Reading.' }, call('t1', 'read', { path: 'a.ts' })],
      },
      { type: 'tool_result', ts: at(2), id: 't1', content: 'file body', isError: false },
      { type: 'llm_response', ts: at(3), content: [{ type: 'text', text: 'Done.' }] },
    ];
    const entries = await watch();
    expect(entries.map((e) => [e['role'], e['tool'] ?? e['text']])).toEqual([
      ['user', 'read it'],
      ['assistant', 'Reading.'],
      ['tool', 'read'],
      ['assistant', 'Done.'],
    ]);
    expect(entries[2]).toMatchObject({ input: { path: 'a.ts' }, output: 'file body' });
  });

  it('settles a successful call that returned nothing', async () => {
    journal.events = [
      { type: 'tool_use', ts: at(1), id: 't1', name: 'bash', input: { command: 'true' } },
      { type: 'tool_result', ts: at(2), id: 't1', content: '', isError: false },
      { type: 'user_input', ts: at(3), content: 'next' },
    ];
    const entries = await watch();
    expect(entries.map((e) => e['role'])).toEqual(['tool', 'user']);
    expect(entries[0]).toMatchObject({ tool: 'bash', output: '', isError: false });
  });

  it('keeps an interrupted call where it happened instead of moving it to the end', async () => {
    journal.events = [
      { type: 'tool_use', ts: at(1), id: 't1', name: 'bash', input: { command: 'sleep' } },
      { type: 'user_input', ts: at(2), content: 'never mind' },
      { type: 'llm_response', ts: at(3), content: [{ type: 'text', text: 'Stopped.' }] },
    ];
    expect((await watch()).map((e) => e['role'])).toEqual(['tool', 'user', 'assistant']);
  });

  it('shows one row for a call recorded in llm_response, tool_use and the audit pair', async () => {
    journal.events = [
      { type: 'llm_response', ts: at(1), content: [call('t1', 'read', { path: 'a.ts' })] },
      { type: 'tool_use', ts: at(1), id: 't1', name: 'read', input: { path: 'a.ts' } },
      { type: 'tool_call_start', ts: at(1), id: 't1', name: 'read', input: { path: 'a.ts' } },
      { type: 'tool_call_end', ts: at(2), id: 't1', name: 'read', durationMs: 12, outputSize: 4 },
      { type: 'tool_result', ts: at(2), id: 't1', content: 'boom', isError: true },
    ];
    const entries = await watch();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      role: 'error',
      tool: 'read',
      input: { path: 'a.ts' },
      output: 'boom',
      durationMs: 12,
      isError: true,
    });
  });
});
