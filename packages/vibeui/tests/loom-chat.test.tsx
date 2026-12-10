/**
 * @vitest-environment jsdom
 *
 * The conversation's Loom panel is the shared surface on the workspace
 * connection: it asks for this session's runs once connected, reads the loom
 * reply frames from the transport, and keeps each conversation to its own
 * scope so switching projects cannot surface another conversation's runs.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LoomChatDraft } from '@wrongstack/project-surfaces/loom/loom-chat-command';
import { ChatLoom } from '../src/components/loom-chat';

type Frame = { type: string; payload?: unknown };

const sent: { type: string; payload: Record<string, unknown> }[] = [];
let listeners: ((frame: Frame) => void)[] = [];
const controller = {
  send: (type: string, payload: Record<string, unknown> = {}) => {
    sent.push({ type, payload });
    return true;
  },
  subscribe: (listener: (frame: Frame) => void) => {
    listeners.push(listener);
    return () => {
      listeners = listeners.filter((candidate) => candidate !== listener);
    };
  },
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  sent.length = 0;
  listeners = [];
});

afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
});

async function render(sessionId: string, scopeKey: string, connected = true) {
  await act(async () => {
    root?.render(
      <ChatLoom
        controller={controller}
        sessionId={sessionId}
        scopeKey={scopeKey}
        connected={connected}
      />,
    );
  });
}

async function renderWithDraft(draft: LoomChatDraft, onConsumed: (draft: LoomChatDraft) => void) {
  await act(async () => {
    root?.render(
      <ChatLoom
        controller={controller}
        sessionId="sess-1"
        scopeKey="project-a"
        connected
        draft={draft}
        onDraftConsumed={onConsumed}
      />,
    );
  });
}

async function deliver(type: string, payload: Record<string, unknown>) {
  await act(async () => {
    for (const listener of [...listeners]) listener({ type, payload });
  });
}

function runsList(): HTMLElement | null {
  return container?.querySelector('[aria-label="Runs started in this conversation"]') ?? null;
}

function button(text: string): HTMLButtonElement | undefined {
  return [...(container?.querySelectorAll('button') ?? [])].find(
    (candidate) => candidate.textContent === text,
  );
}

describe('ChatLoom', () => {
  it("asks for this session's runs once connected and shows a returned run", async () => {
    await render('sess-1', 'project-a');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.type).toBe('loom.chat.list');
    expect(sent[0]?.payload['sessionId']).toBe('sess-1');
    const token = sent[0]?.payload['token'];
    expect(typeof token).toBe('string');
    await deliver('loom.chat.state', {
      token,
      sessionId: 'sess-1',
      runs: [{ runId: 'run-1', ref: 'bundled:review', status: 'running' }],
    });
    expect(runsList()?.textContent).toContain('bundled:review');
    expect(runsList()?.textContent).toContain('Running');
  });

  it('forwards only loom reply frames to the panel', async () => {
    await render('sess-1', 'project-a');
    await deliver('run.result', { token: 'other', result: 'x' });
    expect(runsList()).toBeNull();
  });

  it('keeps each conversation to its own scope', async () => {
    await render('sess-1', 'project-a');
    const oldToken = sent[0]?.payload['token'];
    await deliver('loom.chat.state', {
      token: oldToken,
      sessionId: 'sess-1',
      runs: [{ runId: 'run-1', ref: 'bundled:review', status: 'success' }],
    });
    expect(runsList()).not.toBeNull();
    // Another project's conversation: the panel resets and asks for that session.
    await render('sess-2', 'project-b');
    expect(runsList()).toBeNull();
    expect(sent.at(-1)?.type).toBe('loom.chat.list');
    expect(sent.at(-1)?.payload['sessionId']).toBe('sess-2');
    // A late reply to the previous conversation cannot surface here.
    await deliver('loom.chat.state', {
      token: oldToken,
      sessionId: 'sess-1',
      runs: [{ runId: 'run-1', ref: 'bundled:review', status: 'success' }],
    });
    expect(runsList()).toBeNull();
  });

  it('stops listening on unmount', async () => {
    await render('sess-1', 'project-a');
    expect(listeners).toHaveLength(1);
    await act(async () => root?.unmount());
    root = null;
    expect(listeners).toHaveLength(0);
  });

  it('does not send while disconnected', async () => {
    await render('sess-1', 'project-a', false);
    expect(sent).toHaveLength(0);
    expect(button('Run Loom pipeline')?.disabled).toBe(true);
  });

  it('forwards a composer draft to the panel and reports it consumed once', async () => {
    const consumed: LoomChatDraft[] = [];
    const draft = { ref: 'bundled:review', inputsText: '{"task":"Check it"}' };
    await renderWithDraft(draft, (consumedDraft) => consumed.push(consumedDraft));
    expect(consumed).toEqual([draft]);
    expect(button('Hide Loom run review')).toBeDefined();
    // Re-rendering with the same object must not apply the draft again.
    await renderWithDraft(draft, (consumedDraft) => consumed.push(consumedDraft));
    expect(consumed).toHaveLength(1);
  });

  it('applies a repeated command as a new draft object', async () => {
    const consumed: LoomChatDraft[] = [];
    await renderWithDraft({ ref: 'a:1' }, (consumedDraft) => consumed.push(consumedDraft));
    await renderWithDraft({ ref: 'b:2' }, (consumedDraft) => consumed.push(consumedDraft));
    expect(consumed.map((draft) => draft.ref)).toEqual(['a:1', 'b:2']);
    expect(consumed[0]).not.toBe(consumed[1]);
  });
});
