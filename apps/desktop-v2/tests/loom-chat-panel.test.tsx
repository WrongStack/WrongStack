/**
 * @vitest-environment jsdom
 *
 * The conversation's Loom panel is the shared surface on the session's engine
 * reader: it asks for this session's runs once connected, reads the loom reply
 * frames from that reader, and reports a failed send instead of queueing it.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineEvent } from '../src/engine-state-types.js';
import { backendStream } from '../src/engine-stream.js';
import { LoomChatPanel, useLoomChatReview } from '../src/LoomChatPanel.js';

const CONVERSATION = 'loom-chat-panel-test';

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let sent: { type: string; payload: Record<string, unknown> }[] = [];
let emit: ((event: EngineEvent) => void) | null = null;
let stopped = false;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  sent = [];
  emit = null;
  stopped = false;
  // The panel reads and sends on the registry's reader for this conversation.
  const stream = backendStream('engine', CONVERSATION);
  const listen = stream.listen.bind(stream);
  stream.listen = (listener) => {
    emit = listener;
    const stop = listen(listener);
    return () => {
      stopped = true;
      if (emit === listener) emit = null;
      stop();
    };
  };
  stream.send = async (type: string, payload: Record<string, unknown> = {}) => {
    sent.push({ type, payload });
  };
});

afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
});

async function render(connected = true, onError: (error: unknown) => void = () => {}) {
  await act(async () => {
    root?.render(
      <LoomChatPanel
        id={CONVERSATION}
        sessionId="sess-1"
        scopeKey="project-root"
        connected={connected}
        onError={onError}
      />,
    );
  });
}

async function deliver(event: EngineEvent) {
  await act(async () => {
    emit?.(event);
  });
}

function button(text: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find(
    (candidate) => candidate.textContent === text,
  );
}

describe('LoomChatPanel', () => {
  it("asks for this session's runs once connected and shows a returned run", async () => {
    await render();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.type).toBe('loom.chat.list');
    expect(sent[0]?.payload['sessionId']).toBe('sess-1');
    const token = sent[0]?.payload['token'];
    expect(typeof token).toBe('string');
    await deliver({
      type: 'loom.chat.state',
      payload: {
        token,
        sessionId: 'sess-1',
        runs: [{ runId: 'run-1', ref: 'bundled:review', status: 'running' }],
      },
    });
    expect(container?.textContent).not.toContain('bundled:review');
    await act(async () => button('Loom activity')?.click());
    const runs = document.querySelector('[aria-label="Runs started in this conversation"]');
    expect(runs?.textContent).toContain('bundled:review');
    expect(runs?.textContent).toContain('Running');
  });

  it("ignores frames that are not this panel's loom replies", async () => {
    await render();
    // Another surface's frame never reaches the panel (the adapter filters it)…
    await deliver({ type: 'run.result', payload: { token: 'other', result: 'x' } });
    // …and a loom reply to somebody else's request is dropped by its token.
    await deliver({
      type: 'loom.chat.state',
      payload: { token: 'not-this-request', sessionId: 'sess-1', runs: [] },
    });
    expect(container?.querySelector('[aria-label="Runs started in this conversation"]')).toBeNull();
  });

  it('reports a failed send instead of queueing it', async () => {
    const errors: unknown[] = [];
    await render(true, (error) => errors.push(error));
    const token = sent[0]?.payload['token'];
    await deliver({
      type: 'loom.chat.state',
      payload: {
        token,
        sessionId: 'sess-1',
        runs: [{ runId: 'run-1', ref: 'bundled:review', status: 'success' }],
      },
    });
    backendStream('engine', CONVERSATION).send = async () => {
      throw new Error('engine gone');
    };
    await act(async () => button('Loom activity')?.click());
    const refresh = button('Refresh runs');
    expect(refresh).toBeTruthy();
    await act(async () => {
      refresh?.click();
    });
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe('engine gone');
    // Nothing was queued: the list holds only the request made before the failure.
    expect(sent).toHaveLength(1);
  });

  it('prepares an agent follow-up without sending untrusted output or another request', async () => {
    const drafts: string[] = [];
    const focusComposer = vi.fn();
    function Workspace({ conflict }: { conflict: boolean }) {
      const review = useLoomChatReview({
        id: CONVERSATION,
        projectId: 'project',
        scopeKey: 'workdir',
        active: true,
        navigate: vi.fn(),
        state: { sessionId: 'sess-1', connected: true, synced: true, inputs: [], messages: [] },
        composer: {
          draft: 'My draft',
          draftConflict: conflict,
          focusComposer,
          onError: String,
          onDraftChange: async (text) => {
            drafts.push(text);
            return true;
          },
        },
      });
      return <LoomChatPanel {...review.panel} />;
    }
    await act(async () => root?.render(<Workspace conflict />));
    const runId = 'lr_20261215121000_abcdef';
    const run = {
      runId,
      ref: 'bundled:repeat-check',
      startedBy: 'agent',
      workRef: 'goal:b1:c1',
      status: 'success',
      result: 'UNTRUSTED',
      costUsd: 0.25,
      maxCostUsd: 2,
      checks: [{ step: 'test', attempt: 1, outcome: 'failed', exitCode: 7 }],
    };
    await deliver({ type: 'loom.chat.state', payload: { sessionId: 'sess-1', runs: [run] } });
    await act(async () => button('Loom activity')?.click());
    const panel = document.querySelector('[data-testid="loom-chat"]');
    expect(panel?.textContent).toContain('Started by agent');
    expect(panel?.textContent).toContain('goal:b1:c1');
    expect(panel?.textContent).toContain('exit 7');
    expect(panel?.textContent).toContain('$0.2500');
    expect(panel?.textContent).toContain('$2');
    expect(button('Continue with result')).toBeUndefined();
    await act(async () => root?.render(<Workspace conflict={false} />));
    await act(async () => button('Continue with result')?.click());
    expect(focusComposer).toHaveBeenCalledOnce();
    expect(drafts).toEqual([expect.stringContaining(runId)]);
    expect(drafts[0]).toMatch(/^My draft\n\nUse loom_result/);
    expect(drafts[0]).not.toContain('UNTRUSTED');
    expect(sent.map((s) => s.type)).toEqual(['loom.chat.list']);
  });

  it('stops reading the engine reader on unmount', async () => {
    await render();
    expect(emit).not.toBeNull();
    await act(async () => root?.unmount());
    root = null;
    expect(stopped).toBe(true);
    expect(emit).toBeNull();
  });

  it('reopens a repeat review but does not replay a consumed draft or leak it to another project', async () => {
    const draft = { ref: 'bundled:review', inputsText: '{"brief":"check docs"}' };
    function Workspace({ projectId, active }: { projectId: string; active: boolean }) {
      const review = useLoomChatReview({
        id: CONVERSATION,
        projectId,
        scopeKey: 'workdir',
        state: { sessionId: 'sess-1', connected: true, synced: true, inputs: [], messages: [] },
        composer: {
          draft: '',
          draftConflict: false,
          focusComposer: vi.fn(),
          onDraftChange: async () => true,
          onError: String,
        },
        active,
        navigate: () => {},
      });
      return (
        <>
          <button type="button" onClick={() => review.navigate({ loomDraft: draft })}>
            Submit typed review
          </button>
          {active && <LoomChatPanel {...review.panel} onError={() => {}} />}
        </>
      );
    }
    const show = (projectId: string, active = true) =>
      act(async () => root?.render(<Workspace projectId={projectId} active={active} />));
    const form = () => document.querySelector('form[aria-label="Review Loom run"]');
    const submit = () => act(async () => button('Submit typed review')?.click());
    const request = (type: string) => sent.findLast((frame) => frame.type === type)?.payload;

    await show('project-1');
    await submit();
    expect(form()).toBeTruthy();
    await deliver({
      type: 'loom.state',
      payload: {
        ...request('loom.state.get'),
        available: true,
        runs: [],
        approvals: [],
        library: [{ kind: 'pipeline', tier: 'bundled', id: 'review', ref: draft.ref }],
      },
    });
    expect(request('loom.pipeline.get')).toMatchObject({ ref: draft.ref });
    await deliver({
      type: 'loom.pipeline',
      payload: { ...request('loom.pipeline.get'), inputs: [], issues: [] },
    });
    expect(form()?.querySelector('textarea')?.value).toBe(draft.inputsText);
    await act(async () => button('Close review')?.click());
    expect(form()).toBeNull();
    await submit();
    expect(form()).toBeTruthy();

    await show('project-1', false);
    await show('project-1');
    expect(form()).toBeNull();
    await submit();
    expect(form()).toBeTruthy();
    // Even when the workdir and engine session ID match, the review belongs to one project.
    await show('project-2');
    expect(form()).toBeNull();
    expect(request('loom.chat.start')).toBeUndefined();
  });

  it('does not send while disconnected', async () => {
    await render(false);
    expect(sent).toHaveLength(0);
    expect(button('Run Loom pipeline')).toBeUndefined();
    expect(button('Loom activity')).toBeUndefined();
  });
});
