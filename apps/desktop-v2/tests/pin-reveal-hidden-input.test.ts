// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { EngineWorkspace } from '../src/EngineWorkspace';
import { emptyEngineState, reduceEngine } from '../src/engine-state';

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean | undefined };
let workspaceState = emptyEngineState;
const workspaceSend = vi.fn(async () => {});
const workspaceCommand = async () => ({});

vi.mock('../src/useEngine', () => ({
  useEngine: () => ({ state: workspaceState, send: workspaceSend, command: workspaceCommand }),
}));

const request = {
  id: 'pending-question',
  title: 'Pending question',
  tabs: [
    {
      id: 'tab',
      label: 'Question',
      questions: [{ id: 'answer', prompt: 'Answer this', kind: 'text' as const }],
    },
  ],
};

it('reveals the conversation when a saved pin is clicked while inputs hide the transcript', async () => {
  const prior = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const scrollTo = Element.prototype.scrollTo;
  const scrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  localStorage.setItem(
    'wrongstack.desktop.message-pins::desktop-tab',
    JSON.stringify(['pinned-message']),
  );
  workspaceState = reduceEngine(
    {
      ...emptyEngineState,
      connected: true,
      synced: true,
      sessionId: 'pin-session',
      messages: [{ id: 'pinned-message', role: 'user', text: 'PINNED BODY' }],
    },
    { type: 'user.input_requested', payload: { request } },
  );
  try {
    await act(async () =>
      root.render(
        createElement(EngineWorkspace, {
          id: 'desktop-tab',
          sessionTitle: 'Pinned session',
          scopeKey: 'scope',
          projectId: '',
          projectRoot: '',
          draft: '',
          mode: 'queue',
          onModeChange: () => {},
          draftConflict: false,
          validateDraft: async () => true,
          onDraftChange: async () => true,
          references: [],
          attachments: [],
          onAttachmentsChange: async () => true,
          onReferencesChange: async () => true,
          inputDrafts: {},
          onInputDraftChange: () => {},
          onSettings: () => {},
          onOpen: () => {},
          onError: () => {},
        }),
      ),
    );
    const initialToggle = host.querySelector('.input-context-toggle button')?.textContent;
    expect(initialToggle).toBeTruthy();
    const pin = host.querySelector<HTMLButtonElement>('.transcript-pins button');
    expect(pin).not.toBeNull();
    await act(async () => pin!.click());
    await act(async () => {
      await new Promise((done) => requestAnimationFrame(done));
    });
    expect(host.querySelector('.input-context-toggle button')?.textContent).not.toBe(initialToggle);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    Element.prototype.scrollTo = scrollTo;
    Element.prototype.scrollIntoView = scrollIntoView;
    vi.unstubAllGlobals();
    localStorage.clear();
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = prior;
  }
});
