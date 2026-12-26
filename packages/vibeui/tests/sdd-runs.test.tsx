/**
 * @vitest-environment jsdom
 *
 * The Spec runs dialog: which runs exist, one run's tasks (also of an older
 * run), and a person's answer to a task in review.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import type { ProtocolEnvelope } from '@wrongstack/webui-protocol';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SddRuns } from '../src/components/sdd-runs';
import { EMPTY_SDD_VIEW, reduceSddFrame } from '../src/lib/sdd-view';

type Connection = 'open' | 'closed';
const sent: { type: string; payload: Record<string, unknown> }[] = [];
let listeners: ((frame: ProtocolEnvelope) => void)[] = [];
let accepts = true;
const send = (type: string, payload: Record<string, unknown> = {}) => {
  if (accepts) sent.push({ type, payload });
  return accepts;
};
const subscribe = (listener: (frame: ProtocolEnvelope) => void) => {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter((l) => l !== listener);
  };
};

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  sent.length = 0;
  listeners = [];
  accepts = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = (connection: Connection = 'open') =>
  act(async () =>
    root.render(<SddRuns controller={{ connection, send, subscribe }} onClose={() => {}} />),
  );
async function deliver(type: string, payload: unknown) {
  await act(async () => {
    for (const listener of [...listeners]) listener({ type, payload } as ProtocolEnvelope);
  });
}
const button = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((el) =>
    el.textContent?.includes(text),
  );
async function click(text: string) {
  const el = button(text);
  expect(el, text).toBeTruthy();
  await act(async () => el?.click());
}
const page = () => document.body.textContent ?? '';

const task = (over: Record<string, unknown> = {}) => ({
  id: 'task-a',
  shortId: 't01',
  title: 'Add the page',
  description: 'A page for reports',
  status: 'review',
  displayStatus: 'review',
  deps: [],
  reviewReason: 'No check could judge it.',
  ...over,
});
const board = (over: Record<string, unknown> = {}, tasks = [task()]) => ({
  runId: 'old',
  title: 'Reports',
  status: 'review',
  updatedAt: 10,
  progress: { total: 2, completed: 1, review: 1 },
  tasks,
  ...over,
});
const LIST = {
  boards: [
    {
      runId: 'old',
      title: 'Reports',
      status: 'review',
      total: 2,
      completed: 1,
      review: 1,
      updatedAt: 10,
    },
    { runId: 'new', title: 'Login', status: 'running', total: 3, completed: 0, updatedAt: 20 },
  ],
};

async function openOldRun(over: Record<string, unknown> = {}) {
  await render();
  await deliver('sdd.board.list', LIST);
  await click('Reports');
  await deliver('sdd.board.snapshot', board(over));
}

describe('SddRuns', () => {
  it('lists runs newest first and asks for the tasks of the one that is opened', async () => {
    await render();
    expect(sent).toEqual([{ type: 'sdd.board.list', payload: {} }]);
    await deliver('sdd.board.list', LIST);
    const rows = [...document.querySelectorAll('.loom-run-row')].map((r) => r.textContent);
    expect(rows[0]).toContain('Login');
    expect(rows[1]).toContain('1 waiting for you');
    await click('Reports');
    expect(sent.at(-1)).toEqual({ type: 'sdd.board.get', payload: { runId: 'old' } });
    // The newest run goes on meanwhile; its board must not replace the open one.
    await deliver('sdd.board.snapshot', board());
    await deliver(
      'sdd.board.snapshot',
      board({ runId: 'new', title: 'Login', status: 'running', updatedAt: 30 }, [
        task({ id: 'task-n', title: 'Other work' }),
      ]),
    );
    expect(page()).toContain('No check could judge it.');
    expect(page()).not.toContain('Other work');
  });

  it('accepts a task of an ended run and shows the new board', async () => {
    await openOldRun();
    await click('Accept');
    expect(sent.at(-1)).toEqual({
      type: 'sdd.board.accept_task',
      payload: { runId: 'old', taskId: 'task-a' },
    });
    expect(button('Accept')?.disabled).toBe(true);
    const done = task({ status: 'completed', displayStatus: 'completed' });
    await deliver('sdd.board.snapshot', board({ status: 'completed' }, [done]));
    await deliver('sdd.board.review_result', { ok: true, taskId: 'task-a', decision: 'accept' });
    expect(button('Accept')).toBeUndefined();
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('sends back with a note and says that the plan must be started again', async () => {
    await openOldRun();
    await click('Send back…');
    const area = document.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        area,
        '  add tests ',
      );
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('Send back');
    expect(sent.at(-1)).toEqual({
      type: 'sdd.board.send_back_task',
      payload: { runId: 'old', taskId: 'task-a', note: 'add tests' },
    });
    await deliver(
      'sdd.board.snapshot',
      board({ status: 'stopped' }, [
        task({ status: 'pending', displayStatus: 'queued', reviewNote: 'add tests' }),
      ]),
    );
    await deliver('sdd.board.review_result', {
      ok: true,
      taskId: 'task-a',
      decision: 'send_back',
      needsRun: true,
    });
    expect(page()).toContain('start the plan again');
    expect(page()).toContain('Your note: add tests');
  });

  it('keeps the answer to a live run closed until the run applied it', async () => {
    await openOldRun({ status: 'running' });
    await click('Accept');
    await deliver('sdd.board.review_result', { ok: true, taskId: 'task-a', decision: 'accept' });
    await deliver('sdd.board.snapshot', board({ status: 'running', updatedAt: 11 }));
    expect(button('Accept')?.disabled).toBe(true);
    // The run ended without reading its queue: the person can answer again.
    await deliver('sdd.board.snapshot', board({ status: 'stopped', updatedAt: 12 }));
    expect(button('Accept')?.disabled).toBe(false);
  });

  it('shows a refusal where the answer was given, and not in another window', async () => {
    await openOldRun();
    const refusal = { ok: false, taskId: 'task-a', decision: 'accept', reason: 'Not in review.' };
    await deliver('sdd.board.review_result', refusal);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    await click('Accept');
    await deliver('sdd.board.review_result', refusal);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('Not in review.');
    expect(button('Accept')?.disabled).toBe(false);
  });

  it('says that an answer was not sent, and loads the board again after a reconnect', async () => {
    await openOldRun();
    accepts = false;
    await click('Accept');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('not sent');
    accepts = true;
    await click('Accept');
    await render('closed');
    sent.length = 0;
    await render('open');
    expect(sent.map((f) => f.type)).toEqual(['sdd.board.list', 'sdd.board.get']);
    expect(button('Accept')?.disabled).toBe(false);
  });

  it('asks again after a destroy and says when the run is gone', async () => {
    await openOldRun();
    sent.length = 0;
    await deliver('sdd.board.snapshot', null);
    expect(sent.map((f) => f.type)).toEqual(['sdd.board.list', 'sdd.board.get']);
    await deliver('sdd.board.list', { boards: [] });
    expect(page()).toContain('no longer stored');
    await click('All runs');
    expect(page()).toContain('No SDD runs yet');
  });
});

describe('reduceSddFrame', () => {
  it('drops malformed runs and tasks', () => {
    const view = [
      { type: 'sdd.board.list', payload: { boards: [null, { title: 'no id' }, LIST.boards[0]] } },
      { type: 'sdd.board.snapshot', payload: { title: 'no id' } },
      { type: 'sdd.board.snapshot', payload: board({}, [null, {}, task()] as never) },
      { type: 'sdd.board.review_result', payload: { ok: true, taskId: '__proto__' } },
    ].reduce((v, frame) => reduceSddFrame(v, frame as ProtocolEnvelope), EMPTY_SDD_VIEW);
    expect(view.runs?.map((r) => r.runId)).toEqual(['old']);
    expect(view.tasks.old?.map((t) => t.id)).toEqual(['task-a']);
    expect(view.pending).toEqual({});
  });
});
