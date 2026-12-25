// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { SddBoardDetail } from '../src/SddBoardDetail';
import { SddRunControls } from '../src/SddLifecycle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(board: Record<string, unknown>, task?: Record<string, unknown>) {
  const host = document.createElement('div');
  act(() =>
    createRoot(host).render(
      createElement(SddBoardDetail, {
        task,
        tasks: task ? [task] : [],
        board,
        waiting: false,
        request: vi.fn(async () => undefined),
        onSelect: vi.fn(),
      }),
    ),
  );
  return host;
}

describe('SDD board activity beside the tasks', () => {
  it('lists the board feed newest first with what happened and when', () => {
    const now = Date.now();
    const host = mount({
      runId: 'r1',
      feed: [
        { ts: now - 5_000, kind: 'completed', text: 'T2 done (Write tests)' },
        { ts: now - 120_000, kind: 'verification_failed', text: 'T1 checks failed' },
      ],
    });
    const lines = [...host.querySelectorAll('article')].map((article) => article.textContent);
    expect(lines[0]).toMatch(/^Completed\d+s agoT2 done \(Write tests\)$/);
    expect(lines[1]).toBe('Verification failed2m agoT1 checks failed');
  });

  it('explains an empty feed', () => {
    expect(mount({ runId: 'r1' }).textContent).toContain('Task pickups, completions');
  });

  it('shows the selected task instead of the feed', () => {
    const host = mount(
      { runId: 'r1', status: 'completed', feed: [{ ts: 1, kind: 'started', text: 'x' }] },
      { id: 't1', shortId: 'T1', title: 'Write tests', status: 'completed' },
    );
    expect(host.querySelector('[aria-label="Board activity"]')).toBeNull();
    expect(host.textContent).toContain('Write tests');
  });

  it('lets a person accept a task in review or send it back, also after the run ended', async () => {
    const request = vi.fn(async () => undefined);
    const task = {
      id: 'a',
      shortId: 't01',
      status: 'review',
      reviewReason: 'The judge gave no verdict',
      merged: true,
    };
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() =>
      root.render(
        createElement(SddBoardDetail, {
          task,
          tasks: [task],
          board: { runId: 'r1', status: 'review' },
          waiting: false,
          request,
          onSelect: vi.fn(),
        }),
      ),
    );
    expect(host.textContent).toContain('The judge gave no verdict');
    const press = (name: string) =>
      act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === name)?.click());
    press('Accept');
    expect(request).toHaveBeenLastCalledWith(
      'sdd.board.accept_task',
      { runId: 'r1', taskId: 'a' },
      'Accept',
    );
    press('Send back');
    expect(request).toHaveBeenCalledTimes(1);
    const field = host.querySelector('textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        field,
        ' add tests ',
      );
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    press('Send back');
    expect(request).toHaveBeenLastCalledWith(
      'sdd.board.send_back_task',
      { runId: 'r1', taskId: 'a', note: 'add tests' },
      'Send back',
    );
  });

  it('steers a live run, and offers a new one for the tasks an ended run left open', () => {
    const request = vi.fn(async (_type: string, _payload: object, _what: string) => undefined);
    const onRunAgain = vi.fn();
    const show = (status: string, task: string) => {
      const host = document.createElement('div');
      act(() =>
        createRoot(host).render(
          createElement(SddRunControls, {
            board: { runId: 'r1', graphId: 'g1', status },
            tasks: [{ status: task }],
            request,
            onRunAgain,
          }),
        ),
      );
      return () => [...host.querySelectorAll('button')];
    };
    const live = show('running', 'pending');
    act(() => live()[0]?.click());
    act(() => live()[1]?.click()); // Stop asks first
    expect(request.mock.calls.map(([type]) => type)).toEqual(['sdd.board.pause']);
    act(() => live()[1]?.click());
    expect(request).toHaveBeenLastCalledWith('sdd.board.stop', { runId: 'r1' }, expect.any(String));

    expect(show('completed', 'completed')()).toEqual([]);
    const again = show('stopped', 'pending')();
    expect(again.map((button) => button.textContent)).toEqual(['Run again']);
    act(() => again[0]?.click());
    expect(onRunAgain).toHaveBeenCalledWith('g1');
  });
});
