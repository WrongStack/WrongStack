/**
 * @vitest-environment jsdom
 *
 * The Pipelines dialog speaks the same loom.* frames as the WebUI: it asks for
 * the state, starts a pipeline with typed inputs, opens the run the server
 * names, follows its journal, and answers approvals.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import type { ProtocolEnvelope } from '@wrongstack/webui-protocol';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LoomPipelines } from '../src/components/loom-pipelines';
import {
  EMPTY_LOOM_VIEW,
  inputValue,
  reduceLoomFrame,
  startablePipelines,
} from '../src/lib/loom-view';

const sent: { type: string; payload: Record<string, unknown> }[] = [];
let listeners: ((frame: ProtocolEnvelope) => void)[] = [];
const controller = {
  connection: 'open' as const,
  send: (type: string, payload: Record<string, unknown> = {}) => {
    sent.push({ type, payload });
    return true;
  },
  subscribe: (listener: (frame: ProtocolEnvelope) => void) => {
    listeners.push(listener);
    return () => {
      listeners = listeners.filter((l) => l !== listener);
    };
  },
};

async function deliver(type: string, payload: Record<string, unknown>) {
  await act(async () => {
    for (const listener of [...listeners]) listener({ type, payload } as ProtocolEnvelope);
  });
}

const STATE = {
  available: true,
  library: [
    {
      kind: 'pipeline',
      tier: 'bundled',
      ref: 'bundled:review-one',
      id: 'review-one',
      title: 'One focused review',
      tags: ['review', 'building-block'],
    },
    {
      kind: 'pipeline',
      tier: 'bundled',
      ref: 'bundled:make-it-pass',
      id: 'make-it-pass',
      title: 'Make a command pass',
      description: 'Runs a command.',
      tags: ['ci'],
    },
    { kind: 'profile', tier: 'bundled', ref: 'bundled:reviewer', id: 'reviewer' },
  ],
  runs: [
    {
      runId: 'lr_1',
      pipelineId: 'gated',
      status: 'waiting',
      createdAt: '2026-12-06T10:00:00Z',
      updatedAt: '2026-12-06T10:00:00Z',
    },
    {
      runId: 'lr_child',
      pipelineId: 'kid',
      status: 'success',
      parentRunId: 'lr_1',
      createdAt: '',
      updatedAt: '',
    },
  ],
  approvals: [
    {
      runId: 'lr_1',
      pipelineId: 'gated',
      node: 'ask',
      seq: 7,
      message: 'Ship it?',
      options: ['ship', 'hold'],
    },
  ],
};

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  sent.length = 0;
  listeners = [];
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const byText = (text: string, selector = 'button') =>
  [...document.querySelectorAll<HTMLElement>(selector)].find((el) =>
    el.textContent?.includes(text),
  );

async function click(el: HTMLElement | undefined) {
  expect(el).toBeTruthy();
  await act(async () => el?.click());
}

async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = Object.getPrototypeOf(el);
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('LoomPipelines', () => {
  it('lists approvals, top-level runs and startable pipelines, and answers an approval', async () => {
    await act(async () =>
      root.render(<LoomPipelines controller={controller} onClose={() => {}} />),
    );
    expect(sent[0]).toEqual({ type: 'loom.state.get', payload: {} });
    await deliver('loom.state', STATE);
    expect(document.body.textContent).toContain('Ship it?');
    expect(byText('kid')).toBeUndefined();
    const cards = [...document.querySelectorAll('.loom-card')].map((c) => c.textContent);
    expect(cards[0]).toContain('Make a command pass');
    expect(cards[1]).toContain('One focused review');
    await click(byText('ship'));
    expect(sent.at(-1)).toEqual({
      type: 'loom.run.approve',
      payload: { runId: 'lr_1', choice: 'ship', approvalSeq: 7 },
    });
  });

  it('starts a pipeline with typed inputs, then follows the run the server names', async () => {
    await act(async () =>
      root.render(<LoomPipelines controller={controller} onClose={() => {}} />),
    );
    await deliver('loom.state', STATE);
    await click(byText('Make a command pass'));
    expect(sent.at(-1)).toEqual({
      type: 'loom.pipeline.get',
      payload: { ref: 'bundled:make-it-pass' },
    });
    await deliver('loom.pipeline', {
      ref: 'bundled:make-it-pass',
      graph: {
        entry: 'command',
        nodes: [
          { id: 'command', type: 'check' },
          { id: 'fix', type: 'agent' },
        ],
        edges: [{ from: 'command', to: 'fix' }],
      },
      inputs: [
        { name: 'command', type: 'string', required: true },
        { name: 'maxFix', type: 'integer', required: false, default: 4 },
      ],
      issues: [],
    });
    const command = document.querySelector<HTMLTextAreaElement>('#loom-input-command');
    const maxFix = document.querySelector<HTMLInputElement>('#loom-input-maxFix');
    expect(maxFix?.value).toBe('4');

    await click(byText('Start'));
    expect(document.body.textContent).toContain('command is required');
    expect(sent.some((f) => f.type === 'loom.run.start')).toBe(false);

    await type(command as HTMLTextAreaElement, 'bun run lint');
    await type(maxFix as HTMLInputElement, '2');
    await click(byText('Start'));
    expect(sent.at(-1)).toEqual({
      type: 'loom.run.start',
      payload: { ref: 'bundled:make-it-pass', inputs: { command: 'bun run lint', maxFix: 2 } },
    });

    await deliver('loom.run.action', {
      action: 'start',
      runId: 'lr_new',
      ok: true,
      message: 'Started',
    });
    // Named before its process wrote it: asked for only once the state lists it.
    expect(sent.some((f) => f.type === 'loom.run.get')).toBe(false);
    expect(document.body.textContent).toContain('Loading run');
    const listedRun = {
      runId: 'lr_new',
      pipelineId: 'make-it-pass',
      status: 'running',
      live: true,
      createdAt: '',
      updatedAt: '',
    };
    await deliver('loom.state', { ...STATE, runs: [listedRun, ...STATE.runs] });
    expect(sent.at(-1)).toEqual({ type: 'loom.run.get', payload: { runId: 'lr_new' } });
    const gets = () => sent.filter((f) => f.type === 'loom.run.get').length;
    await deliver('loom.state', { ...STATE, runs: [listedRun, ...STATE.runs] });
    expect(gets()).toBe(1);
    // A status change reloads the journal.
    await deliver('loom.state', {
      ...STATE,
      runs: [{ ...listedRun, status: 'waiting' }, ...STATE.runs],
    });
    expect(gets()).toBe(2);
    await deliver('loom.run.snapshot', {
      run: {
        runId: 'lr_new',
        pipelineId: 'make-it-pass',
        status: 'running',
        live: true,
        createdAt: '',
        updatedAt: '',
      },
      graph: {
        entry: 'command',
        nodes: [
          { id: 'fix', type: 'agent' },
          { id: 'command', type: 'check' },
        ],
        edges: [{ from: 'command', to: 'fix' }],
      },
      events: [{ seq: 1, at: '', type: 'node.started', node: 'command' }],
      truncated: false,
    });
    const steps = [...document.querySelectorAll('.loom-step')];
    expect(steps.map((s) => s.querySelector('.loom-step-name')?.textContent)).toEqual([
      'command',
      'fix',
    ]);
    expect(steps[0]?.className).toContain('loom-step-running');
    expect(byText('Pause')).toBeTruthy();

    await deliver('loom.run.event', {
      runId: 'lr_new',
      event: {
        seq: 2,
        at: '',
        type: 'node.finished',
        node: 'command',
        result: { ok: false, output: { exitCode: 1, log: 'lint failed' } },
      },
    });
    await deliver('loom.run.event', {
      runId: 'lr_new',
      event: {
        seq: 3,
        at: '',
        type: 'approval.requested',
        request: { node: 'fix', message: 'Let it fix?', options: ['yes', 'no'] },
      },
    });
    expect(document.querySelector('.loom-step')?.className).toContain('loom-step-failed');
    await click(
      byText('lint failed', 'button') ??
        (document.querySelector('.loom-step button') as HTMLElement),
    );
    expect(document.querySelector('.loom-step-output')?.textContent).toContain('lint failed');
    await click(byText('yes'));
    expect(sent.at(-1)).toEqual({
      type: 'loom.run.approve',
      payload: { runId: 'lr_new', choice: 'yes', approvalSeq: 3 },
    });
  });

  it('starts a pipeline that only has warnings, and blocks errors and untrusted project pipelines', async () => {
    const library = [
      ...STATE.library,
      { kind: 'pipeline', tier: 'user', ref: 'user:warned', id: 'warned', title: 'Warned' },
      { kind: 'pipeline', tier: 'user', ref: 'user:broken', id: 'broken', title: 'Broken' },
      {
        kind: 'pipeline',
        tier: 'project',
        ref: 'project:team',
        id: 'team',
        title: 'Team',
        trusted: false,
      },
    ];
    const graph = { entry: 'a', nodes: [{ id: 'a', type: 'check' }], edges: [] };
    const open = async (title: string, ref: string, issues: string[]) => {
      const back = byText('All pipelines');
      if (back) await click(back);
      await click(byText(title));
      await deliver('loom.pipeline', { ref, graph, inputs: [], issues });
      return byText('Start') as HTMLButtonElement;
    };
    await act(async () =>
      root.render(<LoomPipelines controller={controller} onClose={() => {}} />),
    );
    await deliver('loom.state', { ...STATE, library });

    const warned = await open('Warned', 'user:warned', [
      'warning nodes.x: Unreachable from the entry node',
    ]);
    expect(warned.disabled).toBe(false);
    expect(document.querySelector('.loom-warnings')?.textContent).toContain('Unreachable');
    expect(document.querySelector('.loom-start .form-error')).toBeNull();
    await click(warned);
    expect(sent.at(-1)).toEqual({
      type: 'loom.run.start',
      payload: { ref: 'user:warned', inputs: {} },
    });

    const broken = await open('Broken', 'user:broken', ['error nodes.a.run: run is required']);
    expect(broken.disabled).toBe(true);

    const team = await open('Team', 'project:team', []);
    expect(team.disabled).toBe(true);
    expect(document.body.textContent).toContain('wstack loom trust project:team');
  });

  it('shows a refused start and a host without Loom', async () => {
    await act(async () =>
      root.render(<LoomPipelines controller={controller} onClose={() => {}} />),
    );
    await deliver('loom.state', { available: false, unavailableReason: 'no CLI found' });
    expect(document.body.textContent).toContain('no CLI found');
    await deliver('loom.error', {
      request: 'loom.run.start',
      message: 'Project pipeline is not trusted',
    });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('not trusted');
  });
});

describe('loom view', () => {
  it('ignores events for runs it has not opened, and stale events', () => {
    const v = reduceLoomFrame(EMPTY_LOOM_VIEW, {
      type: 'loom.run.event',
      payload: { runId: 'x', event: { seq: 1, at: '', type: 'node.started', node: 'a' } },
    } as ProtocolEnvelope);
    expect(v.runs).toEqual({});
  });

  it('types input values and leaves defaults to the pipeline', () => {
    const int = { name: 'n', type: 'integer', required: false, default: 3 };
    expect(inputValue(int, '3')).toBeUndefined();
    expect(inputValue(int, '5')).toBe(5);
    expect(() => inputValue(int, '2.5')).toThrow(/whole number/);
    expect(inputValue({ name: 'b', type: 'boolean', required: true }, 'true')).toBe(true);
    expect(inputValue({ name: 'a', type: 'array', required: true }, '[1]')).toEqual([1]);
    expect(() => inputValue({ name: 'a', type: 'object', required: true }, '{')).toThrow(/JSON/);
    expect(() => inputValue({ name: 's', type: 'string', required: true }, '  ')).toThrow(
      /required/,
    );
  });

  it('puts building blocks last', () => {
    const state = reduceLoomFrame(EMPTY_LOOM_VIEW, {
      type: 'loom.state',
      payload: STATE,
    } as ProtocolEnvelope).state;
    expect(startablePipelines(state).map((p) => p.id)).toEqual(['make-it-pass', 'review-one']);
  });
});
