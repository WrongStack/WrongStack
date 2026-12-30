/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WORKSPACE_PREFERENCES_KEY } from '../src/lib/workspace-preferences.js';

type Frame = { type: string; payload?: Record<string, unknown> };
let transport: { onMessage: (frame: Frame) => void; onState: (next: string) => void };
vi.mock('../src/lib/transport.js', () => ({
  VibeTransport: class {
    constructor(opts: typeof transport) {
      transport = opts;
    }
    async connect() {}
    send() {
      return true;
    }
    close() {}
  },
  TOKEN_KEY: 'k',
  STABLE_CONNECTION_MS: 10_000,
}));

const { Workspace } = await import('../src/components/workspace.js');

let root: Root;
let container: HTMLDivElement;
const writeText = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() {
        return [];
      }
    },
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }));
  Element.prototype.scrollIntoView ??= () => {};
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  localStorage.clear();
  // Studio view keeps the transcript uncompacted, matching the proven copy-action surface.
  localStorage.setItem(WORKSPACE_PREFERENCES_KEY, JSON.stringify({ view: 'studio' }));
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => root.render(<Workspace />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function connect() {
  await act(async () => {
    transport.onState('open');
    transport.onMessage({
      type: 'session.start',
      payload: {
        sessionId: 's1',
        provider: 'p',
        model: 'm',
        cwd: '/demo',
        isRunning: false,
        eventEpoch: 'epoch-a',
        protocolVersion: 1,
        protocolCapabilities: ['session.user-dedupe'],
        replayMessages: [{ id: 'm1', role: 'assistant', content: 'Hello from the fixture.' }],
      },
    });
    await vi.advanceTimersByTimeAsync(100);
  });
}

describe('Workspace shell', () => {
  it('renders the shell and composer while connecting', () => {
    expect(container.querySelector('.vibe-shell')).not.toBeNull();
    expect(container.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
  });

  it('shows replayed history and copies a completed response once connected', async () => {
    await connect();
    expect(container.textContent).toContain('Hello from the fixture.');
    const copyButton = [...container.querySelectorAll('button')].find(
      (button) => button.getAttribute('aria-label') === 'Copy response',
    );
    if (!copyButton) throw new Error('Completed assistant response should offer a copy action');
    await act(async () => copyButton.click());
    expect(writeText).toHaveBeenCalledWith('Hello from the fixture.');
  });
});
