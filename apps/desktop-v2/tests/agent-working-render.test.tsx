/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { AgentWorking } from '../src/TurnTools';

it('keeps elapsed time live without scanning hidden activity while waiting', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  const container = document.createElement('div');
  const root = createRoot(container);
  const since = Date.now() - 3000;
  const read = vi.fn(() => 'tool.started');
  const timeline = [
    {
      get type() {
        return read();
      },
      payload: { id: 't', name: 'read', sessionId: 's' },
    },
  ];
  try {
    await act(async () => root.render(<AgentWorking waiting since={since} timeline={timeline} />));
    const elapsed = () => container.querySelector('.agent-working-elapsed')?.textContent;
    const initial = elapsed();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(elapsed()).not.toBe(initial);
    expect.soft(read).not.toHaveBeenCalled();
    expect(container.querySelector('.agent-working-step')).toBeNull();
    await act(async () =>
      root.render(<AgentWorking waiting={false} since={since} timeline={timeline} />),
    );
    expect(container.querySelector('.agent-working-step')?.textContent).toContain('read');
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
