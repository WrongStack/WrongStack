/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentWatchNoticeRow, AgentWatchStrip } from '../src/components/agent-watches';
import { initialState, reduceFrame } from '../src/lib/session';
import { groupTranscript } from '../src/lib/transcript-view';

const NOW = Date.parse('2026-12-01T10:00:00.000Z');
const session = { ...initialState(), id: 's1' };
const snapshot = {
  entries: [
    {
      kind: 'watch',
      id: 'pw-3',
      sessionId: 's1',
      label: 'dev server state',
      command: 'tail -f app.log',
      until: NOW + 125_000,
    },
    { kind: 'timer', id: 'wk-2', sessionId: 's1', label: 'check the deploy', until: NOW + 45_000 },
    { kind: 'watch', id: 'pw-9', sessionId: 's2', label: 'other session', until: NOW + 9_000 },
  ],
};
const noticeFrame = (sessionId: string) => ({
  type: 'agent_watch.notice',
  payload: {
    sessionId,
    source: 'watch',
    handle: 'pw-3',
    title: 'process_watch pw-3 (dev server state): 1 new line.',
    body: 'READY on :5173',
    ts: NOW,
  },
});

function mount() {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  return {
    host,
    render: (element: ReturnType<typeof createElement>) => act(() => root.render(element)),
    unmount: () => act(() => root.unmount()),
  };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('agent watches in VibeUI', () => {
  it('keeps the snapshot and prints this session’s notices as their own transcript rows', () => {
    let state = reduceFrame(session, { type: 'agent_watch.snapshot', payload: snapshot } as never);
    expect(state.agentWatches.map((entry) => entry.id)).toEqual(['pw-3', 'wk-2', 'pw-9']);
    state = reduceFrame(state, noticeFrame('s2') as never);
    expect(state.messages).toHaveLength(0);
    state = reduceFrame(state, noticeFrame('s1') as never);
    expect(state.messages.at(-1)).toMatchObject({
      role: 'system',
      text: 'process_watch pw-3 (dev server state): 1 new line.',
      watchNotice: { handle: 'pw-3', body: 'READY on :5173' },
    });
    const next = reduceFrame(
      { ...state, messages: [...state.messages, { id: 'n1', role: 'system', text: 'note' }] },
      noticeFrame('s1') as never,
    );
    expect(groupTranscript(next.messages).map((row) => row.kind)).toEqual([
      'message',
      'workspace',
      'message',
    ]);
  });

  it('asks for the set when ready, shows this session’s chips and stops a watch on a second click', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const send = vi.fn(() => true);
    const state = reduceFrame(
      reduceFrame(session, { type: 'agent_watch.snapshot', payload: snapshot } as never),
      noticeFrame('s1') as never,
    );
    const view = mount();
    view.render(
      createElement(AgentWatchStrip, {
        sessionId: 's1',
        entries: state.agentWatches,
        messages: state.messages,
        ready: true,
        send,
      }),
    );
    expect(send).toHaveBeenCalledWith('agent_watch.list', { sessionId: 's1' });
    const chips = [...view.host.querySelectorAll('.agent-watch-chip')];
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'Watch: dev server state, 2m left',
      'Timer: check the deploy, next in 45s',
    ]);
    act(() => (chips[0] as HTMLButtonElement).click());
    expect(view.host.querySelector('.agent-watch-panel')?.textContent).toContain('READY on :5173');
    const stop = () => view.host.querySelector('.agent-watch-stop') as HTMLButtonElement;
    act(() => stop().click());
    expect(send).not.toHaveBeenCalledWith('agent_watch.stop', expect.anything());
    expect(stop().textContent).toContain('Stop now?');
    act(() => stop().click());
    expect(send).toHaveBeenCalledWith('agent_watch.stop', {
      sessionId: 's1',
      kind: 'watch',
      id: 'pw-3',
    });
    view.unmount();
  });

  it('folds long notice output', () => {
    const view = mount();
    const body = Array.from({ length: 5 }, (_, i) => `line ${i + 1}`).join('\n');
    view.render(
      createElement(AgentWatchNoticeRow, {
        notice: { sessionId: 's1', source: 'timer', handle: 'wk-2', title: 'fired', body, ts: NOW },
      }),
    );
    const row = view.host.querySelector('.agent-watch-notice');
    expect(row?.textContent).toContain('timer wk-2');
    expect(row?.textContent).not.toContain('line 4');
    act(() => (row?.querySelector('button') as HTMLButtonElement | null)?.click());
    expect(row?.textContent).toContain('line 5');
    view.unmount();
  });
});
