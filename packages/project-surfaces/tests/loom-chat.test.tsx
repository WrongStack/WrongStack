// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LoomChat } from '../src/loom/LoomChat';

type Frame = { type: string; payload?: unknown };
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
const listeners = new Set<(frame: Frame) => void>();
const subscribe = (listener: (frame: Frame) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const send = vi.fn<(type: string, payload: Record<string, unknown>) => void>();
const req = (type: string) => send.mock.calls.findLast(([name]) => name === type)?.[1];
const emit = (type: string, payload: Record<string, unknown>) =>
  act(() => {
    for (const listener of listeners) listener({ type, payload });
  });
const render = (sessionId: string, draft?: { ref?: string; inputsText?: string; error?: string }) =>
  act(() =>
    root.render(
      <LoomChat
        scopeKey="workspace"
        sessionId={sessionId}
        connected
        send={send}
        subscribe={subscribe}
        draft={draft}
      />,
    ),
  );
const click = (text: string) =>
  act(() => {
    const button = [...container.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === text,
    );
    expect(button).toBeDefined();
    button?.click();
  });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  send.mockClear();
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('matches only a trusted bundled workflow and leaves selection and launch to the user', async () => {
  await act(() =>
    root.render(
      <LoomChat
        scopeKey="workspace"
        sessionId="first"
        connected
        send={send}
        subscribe={subscribe}
        task="Fix the failing parser tests"
      />,
    ),
  );
  await click('Run Loom pipeline');
  const item = {
    kind: 'pipeline',
    tier: 'bundled',
    id: 'make-it-pass',
    ref: 'bundled:make-it-pass',
  };
  await emit('loom.state', {
    ...req('loom.state.get'),
    available: true,
    runs: [],
    approvals: [],
    library: [item, { ...item, tier: 'project', ref: 'project:make-it-pass' }],
  });
  expect(container.textContent).toContain('Run the failing command');
  expect(req('loom.pipeline.get')).toBeUndefined();
  await click('Review suggestion');
  expect(req('loom.pipeline.get')).toMatchObject({ ref: item.ref });
  expect(req('loom.chat.start')).toBeUndefined();
  await render('second');
  await click('Run Loom pipeline');
  await emit('loom.state', {
    ...req('loom.state.get'),
    available: true,
    runs: [],
    approvals: [],
    library: [item],
  });
  expect(container.textContent).not.toContain('Review suggestion');
});

it('requests the run list on connection when HTTP leaves crypto.randomUUID unavailable', async () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  await render('first');
  expect(req('loom.chat.list')?.['token']).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
});

it('previews before sending a single launch and isolates the result and approval by conversation', async () => {
  await render('first');
  const firstList = req('loom.chat.list');
  expect(firstList).toMatchObject({ sessionId: 'first' });
  await click('Run Loom pipeline');
  await emit('loom.state', {
    ...req('loom.state.get'),
    available: true,
    runs: [],
    approvals: [],
    library: [{ kind: 'pipeline', tier: 'bundled', id: 'check', ref: 'bundled:check' }],
  });
  await act(() => {
    const select = container.querySelector('select');
    if (!select) throw new Error('Missing pipeline picker');
    select.value = 'bundled:check';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(req('loom.chat.start')).toBeUndefined();
  await emit('loom.pipeline', { ...req('loom.pipeline.get'), inputs: [], issues: [] });
  await click('Confirm and run');
  await click('Submitting…');
  expect(send.mock.calls.filter(([name]) => name === 'loom.chat.start')).toHaveLength(1);
  const launch = req('loom.chat.start');
  expect(launch).toMatchObject({ sessionId: 'first', ref: 'bundled:check', inputs: {} });
  const waiting = {
    runId: 'lr_test',
    ref: 'bundled:check',
    status: 'waiting',
    approval: {
      seq: 9,
      node: 'gate',
      message: 'Continue this workflow?',
      options: ['Continue now'],
    },
  };
  await emit('loom.chat.state', { ...launch, runs: [waiting] });
  await click('Continue now');
  const approval = req('loom.chat.approve');
  expect(approval).toMatchObject({
    sessionId: 'first',
    runId: 'lr_test',
    approvalSeq: 9,
    choice: 'Continue now',
  });
  await render('second');
  const secondList = req('loom.chat.list');
  expect(secondList).toMatchObject({ sessionId: 'second' });
  await emit('loom.chat.state', {
    ...approval,
    runs: [{ ...waiting, status: 'success', result: 'Private result' }],
  });
  await emit('loom.chat.state', { ...secondList, sessionId: 'first', runs: [waiting] });
  expect(container.textContent).not.toContain('Private result');
  expect(container.textContent).not.toContain('Continue this workflow?');
  await render('first');
  await emit('loom.chat.state', {
    ...req('loom.chat.list'),
    runs: [{ ...waiting, status: 'success', result: 'Private result' }],
  });
  expect(container.textContent).toContain('Succeeded');
  expect(container.textContent).toContain('Private result');
});

it('reviews a typed pipeline with its inputs but never starts it on submit from chat', async () => {
  await render('first', { ref: 'check', inputsText: '{"task":"check this diff"}' });
  expect(req('loom.state.get')).toBeDefined();
  await emit('loom.state', {
    ...req('loom.state.get'),
    available: true,
    runs: [],
    approvals: [],
    library: [{ kind: 'pipeline', tier: 'bundled', id: 'check', ref: 'bundled:check' }],
  });
  expect(req('loom.pipeline.get')).toMatchObject({ ref: 'bundled:check' });
  await emit('loom.pipeline', {
    ...req('loom.pipeline.get'),
    inputs: [{ name: 'task', type: 'string', required: true }],
    issues: [],
  });
  expect(req('loom.chat.start')).toBeUndefined();
  expect(container.querySelector('textarea')?.value).toBe('{"task":"check this diff"}');
  await click('Confirm and run');
  expect(req('loom.chat.start')).toMatchObject({
    sessionId: 'first',
    ref: 'bundled:check',
    inputs: { task: 'check this diff' },
  });
});

it('never selects a pipeline by an ambiguous or untrusted bare ID', async () => {
  await render('first', { ref: 'check' });
  await emit('loom.state', {
    ...req('loom.state.get'),
    available: true,
    runs: [],
    approvals: [],
    library: [
      { kind: 'pipeline', tier: 'bundled', id: 'check', ref: 'bundled:check' },
      { kind: 'pipeline', tier: 'project', id: 'check', ref: 'project:check', trusted: false },
    ],
  });
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Choose a pipeline');
  expect(req('loom.pipeline.get')).toBeUndefined();
  expect(req('loom.chat.start')).toBeUndefined();
  expect([...container.querySelectorAll('option')].map((option) => option.value)).toEqual([
    '',
    'bundled:check',
  ]);
});

it('accepts a pushed update for its own conversation and announces a new approval once', async () => {
  await render('first');
  const waiting = {
    runId: 'lr_push',
    ref: 'bundled:check',
    status: 'waiting',
    approval: { seq: 4, node: 'gate', message: 'Ship it?', options: ['go'] },
  };
  // A pushed frame carries no token; it is addressed by session.
  await emit('loom.chat.state', { sessionId: 'first', runs: [waiting] });
  expect(container.textContent).toContain('1 awaiting approval');
  const live = container.querySelector('[aria-live="polite"]');
  expect(live?.textContent).toBe('bundled:check is waiting for approval at gate.');
  expect(container.textContent).toContain('Ship it?');

  // The same request pushed again is not announced twice.
  await emit('loom.chat.state', { sessionId: 'first', runs: [waiting] });
  expect(live?.textContent).toBe('bundled:check is waiting for approval at gate.');

  // Another conversation's push never reaches this panel.
  await emit('loom.chat.state', {
    sessionId: 'second',
    runs: [{ ...waiting, runId: 'lr_other', ref: 'bundled:other' }],
  });
  expect(container.textContent).not.toContain('bundled:other');
});
