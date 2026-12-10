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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EngineEvent } from '../src/engine-state-types.js';
import { backendStream } from '../src/engine-stream.js';
import { LoomChatPanel } from '../src/LoomChatPanel.js';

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
  return [...(container?.querySelectorAll('button') ?? [])].find(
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
    const runs = container?.querySelector('[aria-label="Runs started in this conversation"]');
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

  it('stops reading the engine reader on unmount', async () => {
    await render();
    expect(emit).not.toBeNull();
    await act(async () => root?.unmount());
    root = null;
    expect(stopped).toBe(true);
    expect(emit).toBeNull();
  });

  it('does not send while disconnected', async () => {
    await render(false);
    expect(sent).toHaveLength(0);
    expect(button('Run Loom pipeline')?.disabled).toBe(true);
  });
});
