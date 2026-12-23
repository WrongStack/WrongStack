/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState, reduceFrame } from '../src/lib/session';

type Frame = { type: string; payload?: Record<string, unknown> };
let deliver: ((frame: Frame) => void) | null = null;

vi.mock('../src/lib/transport.js', () => ({
  VibeTransport: class MockTransport {
    constructor(opts: { onMessage: (frame: Frame) => void }) {
      deliver = opts.onMessage;
    }
    async connect() {}
    send() {
      return true;
    }
    close() {}
  },
}));

const { useSession } = await import('../src/lib/use-session.js');

const SAVE_FAILED =
  'This conversation could not be saved. Check the free disk space. Recent messages may be missing when you open it again.';
const SAVE_RESUMED =
  'This conversation is being saved again. Its earlier history may be incomplete.';
const damaged = (detail: string) => `This conversation's journal is damaged: ${detail}`;

describe('session save notices', () => {
  const state = { ...initialState(), id: 'one' };
  const save = (degraded: unknown, sessionId = 'one') => ({
    type: 'session.persistence',
    payload: { sessionId, degraded },
  });

  it('warns when saving fails and says when it works again', () => {
    const failed = reduceFrame(state, save(true));
    expect(failed.notice).toBe(SAVE_FAILED);
    expect(failed.messages.at(-1)).toMatchObject({ role: 'system', text: SAVE_FAILED });

    const resumed = reduceFrame(failed, save(false));
    expect(resumed.notice).toBe(SAVE_RESUMED);
    expect(resumed.messages.map((m) => m.text)).toEqual([SAVE_FAILED, SAVE_RESUMED]);
    expect(new Set(resumed.messages.map((m) => m.id)).size).toBe(2);
  });

  it('ignores another session and a malformed frame', () => {
    expect(reduceFrame(state, save(true, 'two')).messages).toEqual([]);
    expect(reduceFrame(state, save('yes')).messages).toEqual([]);
  });

  it('reports each damage detail once', () => {
    const frame = { type: 'session.damaged', payload: { sessionId: 'one', detail: 'line 4' } };
    const next = reduceFrame(reduceFrame(state, frame), frame);
    expect(next.messages.map((m) => m.text)).toEqual([damaged('line 4')]);
    expect(next.notice).toBe(damaged('line 4'));
  });
});

describe('damage reported while a session opens', () => {
  let root: Root;
  let container: HTMLDivElement;
  let api: ReturnType<typeof useSession>;
  const start = (sessionId: string) =>
    act(async () =>
      deliver?.({
        type: 'session.start',
        payload: { sessionId, provider: 'p', model: 'm', running: false, replayMessages: [] },
      }),
    );
  const damage = (sessionId: string, detail: string) =>
    act(async () => deliver?.({ type: 'session.damaged', payload: { sessionId, detail } }));

  beforeEach(async () => {
    localStorage.clear();
    container = document.createElement('div');
    root = createRoot(container);
    function Harness() {
      api = useSession();
      return null;
    }
    await act(async () => root.render(<Harness />));
    await start('one');
  });
  afterEach(async () => {
    await act(async () => root.unmount());
  });

  // The server reads the journal, and reports its damage, before `session.start`.
  it('shows it once the opened session arrives', async () => {
    await act(async () => void api.switchSession('two'));
    await damage('two', 'line 4');
    await damage('three', 'other tab');
    expect(api.state.messages).toEqual([]);

    await start('two');
    expect(api.state.id).toBe('two');
    expect(api.state.messages.map((m) => m.text)).toEqual([damaged('line 4')]);
    expect(api.state.notice).toBe(damaged('line 4'));
  });

  it('forgets it when the open fails', async () => {
    await act(async () => void api.switchSession('two'));
    await damage('two', 'line 4');
    await act(async () => deliver?.({ type: 'error', payload: { message: 'no such session' } }));
    await act(async () => void api.switchSession('two'));
    await start('two');
    expect(api.state.messages.map((m) => m.text)).not.toContain(damaged('line 4'));
  });
});
