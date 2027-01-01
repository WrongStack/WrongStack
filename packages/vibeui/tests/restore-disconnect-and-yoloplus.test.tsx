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
const sent: Array<{ type: string; payload?: Record<string, unknown> }> = [];

vi.mock('../src/lib/transport.js', () => ({
  VibeTransport: class {
    constructor(opts: typeof transport) {
      transport = opts;
    }
    async connect() {}
    send(type: string, payload?: Record<string, unknown>) {
      sent.push({ type, payload });
      return true;
    }
    close() {}
  },
}));

const { useSession } = await import('../src/lib/use-session.js');

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let api!: ReturnType<typeof useSession>;
const step = (fn: () => void) => act(async () => fn());

beforeEach(() => {
  sent.length = 0;
  localStorage.clear();
});

afterEach(async () => {
  if (root) {
    await act(async () => {
      root!.unmount();
    });
    root = null;
  }
  container?.remove();
  container = null;
});

async function mountSession() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  function Harness() {
    api = useSession();
    return null;
  }
  await act(async () => {
    root!.render(<Harness />);
  });
}

describe('useSession — restore disconnect & YOLO+ submitNext regressions', () => {
  it('cancels pendingSwitch when disconnecting during saved-session restore so reconnect accepts session.start', async () => {
    localStorage.setItem(
      'wrongstack.vibeui.active-session.v1',
      JSON.stringify({ id: 'saved-1', cwd: '/p' }),
    );
    await mountSession();
    await step(() => transport.onState('open'));
    await step(() =>
      transport.onMessage({
        type: 'session.start',
        payload: { sessionId: 'default-1', cwd: '/p', provider: 'x', model: 'm', isRunning: false },
      }),
    );
    expect(api.state.id).toBe('');

    await step(() => transport.onState('closed'));
    await step(() => transport.onState('open'));
    await step(() =>
      transport.onMessage({
        type: 'session.start',
        payload: { sessionId: 'default-2', cwd: '/p', provider: 'x', model: 'm', isRunning: false },
      }),
    );

    expect(api.state.id).toBe('default-2');
    expect(api.ready).toBe(true);
  });

  it('allows automatic submitNext under auto autonomy with yoloPlus=true', async () => {
    await mountSession();
    await step(() => transport.onState('open'));
    await step(() =>
      transport.onMessage({
        type: 'session.start',
        payload: {
          sessionId: 's1',
          cwd: '/p',
          provider: 'x',
          model: 'm',
          isRunning: false,
          replayMessages: [{ role: 'assistant', content: 'done' }],
        },
      }),
    );
    await step(() =>
      transport.onMessage({
        type: 'prefs.updated',
        payload: { sessionId: 's1', autonomy: 'auto', yolo: false, yoloPlus: true },
      }),
    );

    const assistantId = api.state.messages.find((m) => m.role === 'assistant')?.id ?? '';
    let accepted = false;
    await step(() => {
      accepted = api.submitNext('continue', assistantId, true);
    });

    expect(accepted).toBe(true);
    expect(sent.some((f) => f.type === 'user_message')).toBe(true);
  });
});
