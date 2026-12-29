// @vitest-environment jsdom

import type { AgentWatchNotice } from '@wrongstack/webui-protocol';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentWatchNoticeRow } from '../src/AgentWatches';
import type { EngineState } from '../src/engine-state';
import { emptyEngineState, reduceEngine } from '../src/engine-state';
import desktopText from '../src/locales/en/desktop.json';
import { ScheduledJobs } from '../src/ScheduledJobs';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-12-01T10:00:00.000Z');
const base: EngineState = {
  ...emptyEngineState,
  sessionId: 's1',
  messages: [{ id: 'm1', role: 'assistant', text: 'Started the dev server watch.' }],
};
const snapshot = {
  entries: [
    {
      kind: 'watch',
      id: 'pw-3',
      sessionId: 's1',
      label: 'dev server state',
      command: 'tail -f app.log',
      filter: 'READY|ERROR',
      until: NOW + 125_000,
    },
    {
      kind: 'timer',
      id: 'wk-2',
      sessionId: 's1',
      label: 'check the deploy',
      until: NOW + 45_000,
      everyS: 300,
      fires: 2,
    },
    { kind: 'watch', id: 'pw-9', sessionId: 's2', label: 'other', until: NOW + 9_000 },
  ],
};
const notice = (title: string, body?: string) => ({
  type: 'agent_watch.notice',
  payload: { sessionId: 's1', source: 'watch', handle: 'pw-3', title, body, ts: NOW },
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
  document.body.innerHTML = '';
});

describe('agent watches', () => {
  it('keeps notices under the message they followed, only for this conversation', () => {
    const one = reduceEngine(base, notice('process_watch pw-3: 1 new line.', 'READY on :5173'));
    const other = reduceEngine(one, {
      type: 'agent_watch.notice',
      payload: { ...notice('x').payload, sessionId: 's2' },
    });
    expect(other.messages[0]?.noticesAfter).toEqual([
      {
        sessionId: 's1',
        source: 'watch',
        handle: 'pw-3',
        title: 'process_watch pw-3: 1 new line.',
        body: 'READY on :5173',
        ts: NOW,
      },
    ]);
    // A malformed frame adds nothing.
    const bad = reduceEngine(other, { type: 'agent_watch.notice', payload: { sessionId: 's1' } });
    expect(bad.messages[0]?.noticesAfter).toHaveLength(1);
  });

  it('shows this conversation’s watches and timers with the time left, and stops one', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const command = vi.fn(async () => ({ success: true }));
    const live = reduceEngine(
      reduceEngine(base, { type: 'agent_watch.snapshot', payload: snapshot }),
      notice('process_watch pw-3 (dev server state): 1 new line.', 'READY on :5173'),
    );
    const view = mount();
    view.render(createElement(ScheduledJobs, { state: live, command }));
    const chips = [...view.host.querySelectorAll('.agent-watch-chip')];
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'Watch: dev server state, 2m left',
      'Timer: check the deploy, next in 45s',
    ]);
    act(() => vi.advanceTimersByTime(30_000));
    expect(chips[1]?.textContent).toContain('in 15s');

    act(() => (chips[0] as HTMLButtonElement).click());
    const panel = view.host.querySelector('.agent-watch-panel');
    expect(panel?.textContent).toContain('tail -f app.log');
    expect(panel?.textContent).toContain('Lines matching READY|ERROR');
    expect(panel?.textContent).toContain('READY on :5173');
    await act(async () => {
      (view.host.querySelector('.agent-watch-stop') as HTMLButtonElement).click();
    });
    expect(command).toHaveBeenCalledWith(
      'agent_watch.stop',
      { sessionId: 's1', kind: 'watch', id: 'pw-3' },
      ['key.operation_result'],
    );
    view.unmount();
  });

  it('falls back to the timer list for an engine without agent watches, and forgets them on disconnect', () => {
    const view = mount();
    view.render(createElement(ScheduledJobs, { state: base }));
    expect(view.host.textContent).toBe('');
    const live = reduceEngine(base, { type: 'agent_watch.snapshot', payload: snapshot });
    const closed = reduceEngine(live, { type: 'desktop.disconnected', payload: {} });
    expect(closed.results['agent_watch.snapshot']).toBeUndefined();
    view.unmount();
  });

  it('folds long notice output in the transcript row', () => {
    const view = mount();
    const body = Array.from({ length: 6 }, (_, i) => `line ${i + 1}`).join('\n');
    view.render(
      createElement(AgentWatchNoticeRow, {
        notice: { sessionId: 's1', source: 'timer', handle: 'wk-2', title: 'fired', body, ts: NOW },
      }),
    );
    const row = view.host.querySelector('.agent-watch-notice');
    expect(row?.textContent).toContain('timer wk-2');
    expect(row?.textContent).toContain('line 3');
    expect(row?.textContent).not.toContain('line 4');
    act(() => (row?.querySelector('button') as HTMLButtonElement | null)?.click());
    expect(row?.textContent).toContain('line 6');
    view.unmount();
  });
});

it('has a label for every kind of notice source', () => {
  const sources: Record<AgentWatchNotice['source'], true> = {
    watch: true,
    timer: true,
    process: true,
    host: true,
  };
  expect(Object.keys(desktopText.agentWatch.source).sort()).toEqual(Object.keys(sources).sort());
});
