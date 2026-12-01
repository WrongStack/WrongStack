// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AcpRuntimeOptionsResult } from '@wrongstack/contracts/types/acp-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AcpSessionSettings } from '../src/features/console/acp-session-settings';
import { useHqStore } from '../src/hq/data/store';
import { commandEntry } from './hq/fixtures/hq';

const clientId = 'client-1';
const sessionId = 'session-1';
const agentId = 'agent-1';
const connectedProps = { clientId, sessionId, agentId, supported: true, connected: true };
const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

const settings: AcpRuntimeOptionsResult = {
  agentId,
  applied: { provider: 'local', model: 'legacy', effort: 'low' },
  options: [
    {
      id: 'provider',
      name: 'Provider',
      currentValue: 'local',
      options: [{ value: 'local', name: 'Local' }],
    },
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      currentValue: 'legacy',
      options: [{ value: 'fast', name: 'Fast' }],
    },
    {
      id: 'effort',
      name: 'Effort',
      currentValue: 'low',
      options: [
        { value: 'low', name: 'Low' },
        { value: 'high', name: 'High' },
      ],
    },
  ],
};

function openSettings(): void {
  const details = screen.getByText(/^ACP · Model/).closest('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
}

function confirm(index: number, result: AcpRuntimeOptionsResult): void {
  act(() => {
    useHqStore.getState().applyCommandStatus({
      ...commandEntry(`settings-${index}`),
      clientId,
      type: 'acp-config',
      status: 'acked',
      ackStatus: 'completed',
      acpConfig: result,
    });
  });
}

function expectCommand(index: number, payload: object): void {
  expect(fetchHq).toHaveBeenNthCalledWith(
    index,
    '/api/command',
    expect.objectContaining({ method: 'POST', body: expect.any(String) }),
  );
  expect(JSON.parse(String(fetchHq.mock.calls[index - 1]?.[1]?.body))).toEqual({
    clientId,
    type: 'acp-config',
    payload,
  });
}

beforeEach(() => {
  useHqStore.setState(useHqStore.getInitialState(), true);
  let command = 0;
  fetchHq.mockReset();
  fetchHq.mockImplementation(async (path) => {
    if (path !== '/api/command') throw new Error(`Unexpected HQ request ${path}`);
    return Response.json({ commandId: `settings-${++command}` }, { status: 202 });
  });
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ACP session settings', () => {
  it('applies effort and model changes with the confirmed prior values, then resets to defaults', async () => {
    render(<AcpSessionSettings {...connectedProps} />);
    expect(fetchHq).not.toHaveBeenCalled();
    openSettings();
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for the machine');
    expectCommand(1, { sessionId, agentId, action: 'inspect' });
    confirm(1, settings);

    const effort = await screen.findByRole('combobox', { name: 'ACP Effort' });
    const model = screen.getByRole('combobox', { name: 'ACP Model' });
    expect(model).toHaveValue('legacy');
    expect(effort).toHaveValue('low');
    fireEvent.change(effort, { target: { value: 'high' } });
    expect(effort).toBeDisabled();
    const effortValues = { ...settings.applied, effort: 'high' };
    expectCommand(2, {
      sessionId,
      agentId,
      action: 'set',
      values: effortValues,
      expected: settings.applied,
    });
    confirm(2, {
      ...settings,
      applied: effortValues,
      options: settings.options.map((option) =>
        option.id === 'effort' ? { ...option, currentValue: 'high' } : option,
      ),
    });
    expect(await screen.findByText(/local \/ legacy \/ high/)).toBeVisible();
    expect(effort).toHaveValue('high');

    const modelValues = { provider: 'local', model: 'fast' };
    fireEvent.change(model, { target: { value: 'fast' } });
    expectCommand(3, {
      sessionId,
      agentId,
      action: 'set',
      values: modelValues,
      expected: effortValues,
    });
    confirm(3, {
      ...settings,
      applied: modelValues,
      options: settings.options.map((option) =>
        option.id === 'model' ? { ...option, currentValue: 'fast' } : option,
      ),
    });
    expect(await screen.findByText(/local \/ fast/)).toBeVisible();
    const defaults = screen.getByRole('button', { name: 'Use defaults' });
    fireEvent.click(defaults);
    expectCommand(4, { sessionId, agentId, action: 'set', values: {}, expected: modelValues });
    confirm(4, { agentId, options: [], applied: {} });
    expect(await screen.findByText(/does not expose model or effort/)).toBeVisible();
    expect(defaults).toBeDisabled();
  });

  it('shows a rejected acknowledgement, allows refreshing and ignores an old agent when switching', async () => {
    const { rerender } = render(<AcpSessionSettings {...connectedProps} />);
    openSettings();
    act(() => {
      useHqStore.getState().applyCommandStatus({
        ...commandEntry('settings-1'),
        clientId,
        type: 'acp-config',
        status: 'acked',
        ackStatus: 'failed',
        ackMessage: 'Agent login required.',
      });
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Agent login required.');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expectCommand(2, { sessionId, agentId, action: 'inspect' });
    rerender(<AcpSessionSettings {...connectedProps} agentId="agent-2" />);
    confirm(2, settings);
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    expect(refresh).toBeEnabled();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(refresh);
    expectCommand(3, { sessionId, agentId: 'agent-2', action: 'inspect' });
    confirm(3, { agentId: 'agent-2', options: [], applied: {} });
    expect(await screen.findByText(/does not expose model or effort/)).toBeVisible();
    expect(fetchHq).toHaveBeenCalledTimes(3);
  });

  it.each([
    { supported: false, connected: true, message: 'Restart this client' },
    { supported: true, connected: false, message: 'The client is disconnected.' },
  ])(
    'does not request settings when the client reports "$message"',
    ({ supported, connected, message }) => {
      render(
        <AcpSessionSettings {...connectedProps} supported={supported} connected={connected} />,
      );
      openSettings();
      expect(screen.getByText(new RegExp(message))).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull();
      expect(fetchHq).not.toHaveBeenCalled();
    },
  );
});
