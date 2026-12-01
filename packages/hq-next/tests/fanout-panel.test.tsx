// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControlView } from '../src/features/control/control-view';
import { resetHqLocalPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import { liveSnapshot, snapshotWithClient } from './hq/fixtures/hq';

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

function fleet(names: readonly string[]) {
  const base = snapshotWithClient('client-a');
  const client = base.clients[0]!;
  const session = liveSnapshot('session-a', ['leader']).liveSessions![0]!;
  return {
    ...base,
    clients: names.map((name) => ({
      ...client,
      clientId: `client-${name}`,
      machineId: `machine-${name}`,
      hostname: `host-${name}`,
      capabilities: ['control.receive' as const],
    })),
    liveSessions: names.map((name) => ({
      ...session,
      sessionId: `session-${name}`,
      machineId: `machine-${name}`,
      clientId: `client-${name}`,
      hostname: `host-${name}`,
    })),
  };
}

function commandRequests(): unknown[] {
  return fetchHq.mock.calls
    .filter(([path, init]) => path === '/api/command' && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)));
}

function stubControl(send: () => Promise<Response>): void {
  fetchHq.mockImplementation(async (path) => {
    if (path === '/api/commands?limit=30') return Response.json({ commands: [] });
    if (path === '/api/command') return send();
    throw new Error(`Unexpected HQ request ${path}`);
  });
}

async function openPanel() {
  await act(async () => {
    render(<ControlView />);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Several sessions' }));
  return within(screen.getByTestId('fanout-panel'));
}

beforeEach(() => {
  useHqStore.setState(useHqStore.getInitialState(), true);
  resetHqLocalPrefs();
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Control fan-out', () => {
  it('keeps the original confirmation count and skips sessions lost before and during the run', async () => {
    useHqStore.setState({ snapshot: fleet(['a', 'b', 'c', 'd']) });
    let finishFirst!: (response: Response) => void;
    const first = new Promise<Response>((resolve) => {
      finishFirst = resolve;
    });
    const send = vi
      .fn<() => Promise<Response>>()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(Response.json({ commandId: 'command-d' }));
    stubControl(send);

    const panel = await openPanel();
    fireEvent.click(panel.getByRole('button', { name: 'Select all in scope' }));
    fireEvent.click(panel.getByRole('button', { name: 'FYI' }));
    const message = panel.getByRole('textbox', { name: 'Message to every selected leader' });
    fireEvent.change(message, { target: { value: 'Release notes are ready' } });
    fireEvent.click(panel.getByRole('button', { name: 'Review 4 commands' }));
    const review = within(panel.getByRole('region', { name: 'Send fyi to 4 sessions' }));
    expect(message).toBeDisabled();
    expect(review.getByText('Release notes are ready')).toBeVisible();
    expect(commandRequests()).toEqual([]);

    act(() => useHqStore.setState({ snapshot: fleet(['a', 'c', 'd', 'new']) }));
    expect(review.getByText(/ended, will be skipped/)).toBeVisible();
    expect(review.queryByText(/host-new/)).toBeNull();
    const confirmation = review.getByRole('textbox', { name: 'Confirmation' });
    fireEvent.change(confirmation, { target: { value: '3' } });
    expect(review.getByRole('button', { name: 'Send to 3' })).toBeDisabled();
    fireEvent.change(confirmation, { target: { value: '4' } });
    fireEvent.click(review.getByRole('button', { name: 'Send to 3' }));
    expect(screen.getByRole('button', { name: 'One session' })).toBeDisabled();
    expect(send).toHaveBeenCalledOnce();

    act(() => useHqStore.setState({ snapshot: fleet(['a', 'd', 'new']) }));
    await act(async () => finishFirst(Response.json({ commandId: 'command-a' })));

    const result = await panel.findByRole('status');
    expect(result).toHaveTextContent('Sent to 2 of 4.');
    expect(within(result).getAllByText(/The session ended/)).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'One session' })).toBeEnabled();
    expect(commandRequests()).toEqual(
      ['a', 'd'].map((name) => ({
        clientId: `client-${name}`,
        type: 'btw',
        payload: {
          to: 'leader',
          subject: 'HQ btw',
          body: 'Release notes are ready',
          priority: 'normal',
          sessionId: `session-${name}`,
        },
      })),
    );
    expect(fetchHq.mock.calls.filter(([path]) => path === '/api/commands?limit=30')).toHaveLength(
      2,
    );
  });

  it('shows a refusal on the affected target and does not send the remaining commands', async () => {
    useHqStore.setState({ snapshot: fleet(['a', 'b']) });
    stubControl(async () => Response.json({ error: 'Control request refused' }, { status: 403 }));
    const panel = await openPanel();
    fireEvent.click(panel.getByRole('button', { name: 'Select all in scope' }));
    fireEvent.click(panel.getByRole('button', { name: 'Queue' }));
    fireEvent.change(panel.getByRole('textbox', { name: 'Message to every selected leader' }), {
      target: { value: 'Review the draft next' },
    });
    fireEvent.click(panel.getByRole('button', { name: 'Review 2 commands' }));
    const review = within(panel.getByRole('region', { name: 'Send queue to 2 sessions' }));
    fireEvent.change(review.getByRole('textbox', { name: 'Confirmation' }), {
      target: { value: '2' },
    });
    fireEvent.click(review.getByRole('button', { name: 'Send to 2' }));

    const summary = await panel.findByRole('status');
    expect(summary).toHaveTextContent('Sent to 0 of 2.');
    expect(within(summary).getByText('Control request refused')).toBeVisible();
    expect(within(summary).getByText(/Not sent: the server refused/)).toBeVisible();
    expect(panel.getByRole('checkbox', { name: /host-a.*Failed/ })).toBeChecked();
    expect(panel.getByRole('checkbox', { name: /host-b.*Skipped/ })).toBeChecked();
    expect(commandRequests()).toHaveLength(1);
  });

  it('requires the abort word and blocks confirmation when every reviewed session has ended', async () => {
    useHqStore.setState({ snapshot: fleet(['a', 'b']) });
    stubControl(async () => Response.json({ commandId: 'unexpected-command' }));
    const panel = await openPanel();
    fireEvent.click(panel.getByRole('checkbox', { name: /host-a/ }));
    fireEvent.click(panel.getByRole('checkbox', { name: /host-b/ }));
    fireEvent.click(panel.getByRole('button', { name: 'Abort' }));
    fireEvent.click(panel.getByRole('button', { name: 'Review 2 commands' }));
    const review = within(panel.getByRole('region', { name: 'Send abort to 2 sessions' }));
    const confirmation = review.getByRole('textbox', { name: 'Confirmation' });
    fireEvent.change(confirmation, { target: { value: '2' } });
    expect(review.getByRole('button', { name: 'Send to 2' })).toBeDisabled();
    fireEvent.change(confirmation, { target: { value: 'ABORT 2' } });
    expect(review.getByRole('button', { name: 'Send to 2' })).toBeEnabled();

    act(() => useHqStore.setState({ snapshot: fleet(['new']) }));
    expect(review.getAllByText(/ended, will be skipped/)).toHaveLength(2);
    expect(review.getByRole('button', { name: 'Send to 0' })).toBeDisabled();
    fireEvent.click(review.getByRole('button', { name: 'Back' }));
    expect(panel.queryByRole('region', { name: 'Send abort to 2 sessions' })).toBeNull();
    expect(panel.getByRole('checkbox', { name: /host-new/ })).not.toBeChecked();
    expect(commandRequests()).toEqual([]);
  });
});
