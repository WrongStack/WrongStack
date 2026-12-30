import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CheckpointTimeline } from '@/components/CheckpointTimeline';

const handlers = new Map<string, (msg: { payload: object }) => void>();
const client = {
  isConnected: true,
  send: vi.fn().mockReturnValue(true),
  on(name: string, handler: (msg: { payload: object }) => void) {
    handlers.set(name, handler);
    return () => handlers.delete(name);
  },
};
let sessionId = 'tab-a';
vi.mock('@/hooks/useWebSocket', () => ({ useWebSocket: () => ({ client }) }));
vi.mock('@/stores', () => ({ useActiveSessionId: () => sessionId, useConfigStore: () => true }));
const close = vi.fn();
const dialog = () => <CheckpointTimeline open onClose={close} />;
function reply(type: string, payload: object) {
  act(() => handlers.get(type)?.({ payload }));
}
function list(overrides: object = {}) {
  reply('session.checkpoints', {
    sessionId,
    requestId: client.send.mock.calls[0]?.[0].payload.requestId,
    journalRevision: 'reviewed',
    supportsRewindModes: true,
    checkpoints: [
      { promptIndex: 0, promptPreview: 'Earlier', fileCount: 9 },
      { promptIndex: 1, promptPreview: 'Selected', fileCount: 2 },
      { promptIndex: 2, promptPreview: 'Later', fileCount: 1 },
    ],
    ...overrides,
  });
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  sessionId = 'tab-a';
});

describe('CheckpointTimeline', () => {
  it.each(['files', 'conversation', 'both'])('confirms %s exactly once', (mode) => {
    render(dialog());
    expect(client.send.mock.calls[0]?.[0].payload).toMatchObject({
      sessionId,
      includeRevision: true,
    });
    list();
    fireEvent.click(screen.getByText('Selected'));
    expect(screen.getByText(/Listed checkpoints: 2 .*File snapshots: 3/)).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Confirm restore' });
    fireEvent.click(confirm);
    fireEvent.click(screen.getByRole('radio', { name: new RegExp('^' + mode, 'i') }));
    expect(client.send).toHaveBeenCalledTimes(1);
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(client.send).toHaveBeenCalledTimes(2);
    const requestId = client.send.mock.calls[1]?.[0].payload.requestId;
    expect(requestId).toBeTruthy();
    expect(client.send).toHaveBeenLastCalledWith(
      {
        type: 'session.rewind',
        payload: {
          sessionId,
          requestId,
          mode,
          checkpointIndex: 1,
          expectedJournalRevision: 'reviewed',
        },
      },
      { queueIfDisconnected: false },
    );
    reply('key.operation_result', { success: true, requestId: 'other' });
    reply('key.operation_result', { success: true, requestId, sessionId: 'other' });
    expect(close).not.toHaveBeenCalled();
    reply('key.operation_result', { success: true, requestId, sessionId });
    expect(close).toHaveBeenCalledOnce();
  });

  it('discards the preview on navigation and ignores replies from the previous tab', () => {
    const view = render(dialog());
    list();
    fireEvent.click(screen.getByText('Selected'));
    fireEvent.click(screen.getByText('Back'));
    fireEvent.click(screen.getByText('Later'));
    expect(client.send).toHaveBeenCalledTimes(1);
    sessionId = 'tab-b';
    view.rerender(dialog());
    list({ sessionId: 'tab-a' });
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByText('Selected')).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it.each([{ supportsRewindModes: false }, { journalRevision: undefined }])(
    'refuses unsafe previews %o',
    (overrides) => {
      render(dialog());
      list(overrides);
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.queryByText('Selected')).toBeNull();
    },
  );

  it('shows an empty session without restore controls', () => {
    render(dialog());
    list({ checkpoints: [] });
    expect(screen.getByText('No checkpoints yet')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('reports a rejected send without queuing a restore', () => {
    render(dialog());
    list();
    fireEvent.click(screen.getByText('Selected'));
    fireEvent.click(screen.getByRole('radio', { name: /^Files/ }));
    client.send.mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
    expect(screen.getByRole('alert').textContent).toMatch(/not sent/);
    expect(close).not.toHaveBeenCalled();
  });

  it('reports the matching server refusal without closing', () => {
    render(dialog());
    list();
    fireEvent.click(screen.getByText('Selected'));
    fireEvent.click(screen.getByRole('radio', { name: /^Both/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
    const requestId = client.send.mock.calls[1]?.[0].payload.requestId;
    reply('key.operation_result', { success: false, requestId, message: 'Journal changed' });
    expect(screen.getByRole('alert').textContent).toBe('Journal changed');
    expect(close).not.toHaveBeenCalled();
  });
});
