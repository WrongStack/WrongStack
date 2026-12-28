/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let transport!: {
  onMessage: (frame: { type: string; payload?: Record<string, unknown> }) => void;
  onState: (next: string) => void;
};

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
}));

const { useSession } = await import('../src/lib/use-session.js');
const { draftKey } = await import('../src/lib/session.js');

let root: Root;
let api: ReturnType<typeof useSession>;
const step = (fn: () => void) => act(async () => fn());
const start = (sessionId: string, extra: Record<string, unknown> = {}) =>
  step(() =>
    transport.onMessage({
      type: 'session.start',
      payload: {
        sessionId,
        cwd: '/p',
        provider: 'x',
        model: 'm',
        isRunning: false,
        replayMessages: [{ role: 'user', content: 'hello' }],
        ...extra,
      },
    }),
  );
const reconnect = async () => {
  await step(() => transport.onState('closed'));
  await step(() => transport.onState('open'));
};

beforeEach(async () => {
  localStorage.clear();
  root = createRoot(document.body.appendChild(document.createElement('div')));
  function Harness() {
    api = useSession();
    return null;
  }
  await act(async () => root.render(<Harness />));
  await step(() => transport.onState('open'));
  await start('A');
  localStorage.setItem(draftKey('A'), '{"text":"my draft"}');
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
});

describe('a connection lost while a clear or a switch is pending', () => {
  it('does not take the resumed conversation for the cleared one', async () => {
    await step(() => void api.clearContext());
    await reconnect();
    await start('A');

    expect(api.state.messages).toHaveLength(1);
    expect(localStorage.getItem(draftKey('A'))).toContain('my draft');
    expect(api.clearGeneration).toBe(0);
    expect(api.sessionTransition).toBe('');
    expect(api.state.notice).toContain('before the clear was confirmed');
  });

  it('still finishes a clear that the server confirms', async () => {
    await step(() => void api.clearContext());
    await start('A', { reset: true, replayMessages: [] });

    expect(localStorage.getItem(draftKey('A'))).toBeNull();
    expect(api.clearGeneration).toBe(1);
  });

  it('does not announce a switch that never happened', async () => {
    await step(() => api.switchSession('B'));
    await reconnect();
    await start('A');

    expect(api.state.id).toBe('A');
    expect(api.ready).toBe(true);
    expect(api.sessionTransition).toBe('');
    expect(api.state.notice).toContain('before the session changed');
  });
});
