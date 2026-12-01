// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { HqNotifySettingsView } from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsView } from '../src/features/notifications/notifications-view';
import type { AlertSettings } from '../src/hq/data/api';
import { useHqStore } from '../src/hq/data/store';
import { snapshot, T0 } from './hq/fixtures/hq';

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const alertSettings: AlertSettings = {
  thresholds: {},
  base: {},
  snoozes: {},
  spend24h: { totalUsd: 0, byProject: {}, byMachine: {} },
};

function requestBodies(method: string, route: string): unknown[] {
  return fetchHq.mock.calls
    .filter(([path, init]) => path === route && init?.method === method)
    .map(([, init]) => JSON.parse(String(init?.body)));
}

function routeSettings(
  notify: HqNotifySettingsView,
  rules = alertSettings,
  write?: (path: string, init: RequestInit) => Response,
): void {
  fetchHq.mockImplementation(async (path, init) => {
    if (init?.method !== undefined && write) return write(path, init);
    if (path === '/api/notify') return Response.json(notify);
    if (path === '/api/alerts/settings') return Response.json(rules);
    throw new Error(`Unexpected HQ request ${path}`);
  });
}

beforeEach(() => {
  useHqStore.setState(useHqStore.getInitialState(), true);
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Notification settings', () => {
  it('keeps a rejected channel draft and shows only the masked address after retry', async () => {
    const url = 'https://receiver.example.test/fixture-only';
    const notify: HqNotifySettingsView = { approvalDelaySeconds: 30, channels: [] };
    const channel: HqNotifySettingsView['channels'][number] = {
      id: 'ops',
      name: 'Webhook (JSON)',
      type: 'webhook',
      enabled: true,
      maskedUrl: 'https://receiver.example.test/…',
      kinds: ['alert', 'machine', 'approval'],
      minSeverity: 'error',
      machineLabels: ['prod', 'gpu'],
      delivered: 0,
      dropped: 0,
    };
    let attempts = 0;
    routeSettings(notify, alertSettings, (path, init) => {
      if (path !== '/api/notify/channels' || init.method !== 'POST') {
        throw new Error(`Unexpected HQ write ${path}`);
      }
      if (++attempts === 1) return Response.json({ error: 'Try again' }, { status: 503 });
      notify.channels = [channel];
      return Response.json(channel);
    });

    render(<NotificationsView />);
    const add = within(await screen.findByRole('region', { name: 'Add a channel' }));
    const submit = add.getByRole('button', { name: 'Add channel' });
    expect(submit).toBeDisabled();
    fireEvent.change(add.getByLabelText('Where'), { target: { value: 'webhook' } });
    fireEvent.change(add.getByLabelText('URL'), { target: { value: url } });
    fireEvent.click(add.getByRole('checkbox', { name: /^Questions/ }));
    fireEvent.change(add.getByLabelText('Alerts to send'), { target: { value: 'error' } });
    fireEvent.change(add.getByLabelText('Only machines labelled'), {
      target: { value: 'prod, gpu' },
    });

    fireEvent.click(submit);
    expect(await add.findByRole('alert')).toHaveTextContent('Try again');
    expect(add.getByLabelText('URL')).toHaveValue(url);
    fireEvent.click(submit);
    const channels = within(await screen.findByRole('region', { name: 'Channels' }));
    expect(channels.getByText(channel.maskedUrl)).toBeVisible();
    expect(channels.getByText(/Errors only/)).toBeVisible();
    expect(channels.queryByText(url)).toBeNull();
    expect(add.getByLabelText('URL')).toHaveValue('');
    const request = {
      name: channel.name,
      type: channel.type,
      url,
      kinds: channel.kinds,
      minSeverity: channel.minSeverity,
      machineLabels: channel.machineLabels,
    };
    expect(requestBodies('POST', '/api/notify/channels')).toEqual([request, request]);
  });

  it('persists pause, resume and machine filters and reports test delivery failures', async () => {
    let channel: HqNotifySettingsView['channels'][number] = {
      id: 'ops-push',
      name: 'Ops push',
      type: 'ntfy',
      enabled: true,
      maskedUrl: 'https://notify.example.test/…',
      kinds: ['machine'],
      minSeverity: 'warn',
      machineLabels: ['prod'],
      delivered: 0,
      dropped: 0,
    };
    const notify: HqNotifySettingsView = { approvalDelaySeconds: 30, channels: [channel] };
    const route = '/api/notify/channels/ops-push';
    let testAttempts = 0;
    routeSettings(notify, alertSettings, (path, init) => {
      if (path === route && init.method === 'PATCH') {
        channel = { ...channel, ...JSON.parse(String(init.body)) };
      } else if (path === `${route}/test` && init.method === 'POST') {
        if (++testAttempts === 1) {
          channel = { ...channel, lastError: { at: T0, message: 'Upstream refused the test' } };
          notify.channels = [channel];
          return Response.json({ error: 'Delivery failed' }, { status: 502 });
        }
        channel = { ...channel, delivered: 1, lastDeliveredAt: T0 };
        delete channel.lastError;
      } else {
        throw new Error(`Unexpected HQ write ${path}`);
      }
      notify.channels = [channel];
      return path === route ? Response.json(channel) : Response.json({ delivered: true });
    });

    render(<NotificationsView />);
    const row = within(await screen.findByRole('listitem'));
    fireEvent.click(row.getByRole('button', { name: 'Pause' }));
    expect(await row.findByRole('button', { name: 'Resume' })).toBeEnabled();
    fireEvent.click(row.getByRole('button', { name: 'Resume' }));
    expect(await row.findByRole('button', { name: 'Pause' })).toBeEnabled();
    fireEvent.click(row.getByRole('button', { name: 'Change' }));
    const filter = row.getByLabelText(/^Only machines labelled/);
    expect(filter).toHaveValue('prod');
    fireEvent.change(filter, { target: { value: '' } });
    fireEvent.click(row.getByRole('button', { name: 'Save' }));
    expect(await row.findByText('Every machine')).toBeVisible();
    expect(requestBodies('PATCH', route)).toEqual([
      { enabled: false },
      { enabled: true },
      { machineLabels: [] },
    ]);

    const send = row.getByRole('button', { name: 'Send a test' });
    fireEvent.click(send);
    expect(await row.findByText(/Upstream refused the test/)).toBeVisible();
    expect(row.getByRole('status')).toHaveTextContent('Delivery failed');
    fireEvent.click(send);
    expect(await row.findByText(/1 sent/)).toBeVisible();
    expect(row.getByRole('status')).toHaveTextContent('Test message delivered.');
    expect(row.queryByText(/Upstream refused the test/)).toBeNull();
    expect(requestBodies('POST', `${route}/test`)).toEqual([{}, {}]);
  });

  it('saves a zero delay and disables links when the HQ address is cleared', async () => {
    const route = '/api/notify/settings';
    const notify: HqNotifySettingsView = {
      approvalDelaySeconds: 30,
      publicUrl: 'https://hq.example.test',
      channels: [],
    };
    routeSettings(notify, alertSettings, (path, init) => {
      if (path !== route || init.method !== 'PUT') throw new Error(`Unexpected HQ write ${path}`);
      return Response.json({ approvalDelaySeconds: 0, channels: [] });
    });

    render(<NotificationsView />);
    const delivery = within(await screen.findByRole('region', { name: 'Delivery settings' }));
    const address = delivery.getByLabelText('HQ address for links');
    const delay = delivery.getByRole('spinbutton');
    expect(address).toHaveValue(notify.publicUrl);
    expect(delay).toHaveValue(30);
    fireEvent.change(address, { target: { value: '' } });
    fireEvent.change(delay, { target: { value: '0' } });
    fireEvent.click(delivery.getByRole('button', { name: 'Save' }));

    expect(await delivery.findByRole('status')).toHaveTextContent('Saved.');
    expect(requestBodies('PUT', route)).toEqual([{ publicUrl: null, approvalDelaySeconds: 0 }]);
  });
});

describe('Alert rules and budgets', () => {
  it('validates thresholds and budgets and saves overrides without losing the legacy value', async () => {
    const route = '/api/alerts/settings';
    const rules: AlertSettings = {
      ...alertSettings,
      base: { dailyBudgetUsd: 25 },
      thresholds: {
        dailyBudgetUsd: 35,
        throughputBudgetUsd: 17,
        projectDailyBudgetsUsd: { archived: 15 },
        machineDailyBudgetsUsd: { 'host:runner': 7 },
      },
      spend24h: { totalUsd: 8, byProject: { archived: 5 }, byMachine: { 'host:runner': 3 } },
    };
    const thresholds = {
      throughputBudgetUsd: 17,
      hostDiskFreePct: 0,
      projectDailyBudgetsUsd: { sandbox: 6 },
      machineDailyBudgetsUsd: { 'host:runner': 10.5 },
    };
    useHqStore.setState({
      snapshot: {
        ...snapshot(),
        offlineMachines: [
          {
            key: 'host:retired',
            hostname: 'retired',
            machineIds: ['machine-retired'],
            projects: [{ projectId: 'sandbox', projectName: 'Sandbox' }],
            firstSeenAt: T0,
            lastSeenAt: T0,
          },
        ],
      },
    });
    let attempts = 0;
    routeSettings({ approvalDelaySeconds: 30, channels: [] }, rules, (path, init) => {
      if (path !== route || init.method !== 'PUT') throw new Error(`Unexpected HQ write ${path}`);
      if (++attempts === 1) return Response.json({ error: 'Session expired' }, { status: 403 });
      return Response.json({ ...rules, thresholds });
    });

    render(<NotificationsView />);
    const form = within(await screen.findByRole('region', { name: 'Alert rules and budgets' }));
    const save = await form.findByRole('button', { name: 'Save alert rules' });
    const fleet = form.getByLabelText(/^Fleet budget/);
    const disk = form.getByLabelText(/^Machine disk low below/);
    const project = form.getByLabelText('archived');
    const machine = form.getByLabelText('runner');
    expect(fleet).toHaveValue('35');
    expect(fleet).toHaveAttribute('placeholder', '25');
    expect(project).toHaveValue('15');
    expect(machine).toHaveValue('7');
    expect(form.getByLabelText('retired')).toHaveValue('');
    expect(form.getByText(/\$8.*spent across the fleet/)).toBeVisible();

    fireEvent.change(fleet, { target: { value: '-1' } });
    fireEvent.click(save);
    expect(form.getByRole('status')).toHaveTextContent('Fleet budget per 24 hours');
    fireEvent.change(fleet, { target: { value: '' } });
    fireEvent.change(machine, { target: { value: 'invalid' } });
    fireEvent.click(save);
    expect(form.getByRole('status')).toHaveTextContent('Budgets must be numbers of zero or more.');
    expect(requestBodies('PUT', route)).toEqual([]);

    fireEvent.change(disk, { target: { value: '0' } });
    fireEvent.change(project, { target: { value: '0' } });
    fireEvent.change(form.getByLabelText('Sandbox'), { target: { value: '6' } });
    fireEvent.change(machine, { target: { value: '10.5' } });
    fireEvent.click(save);
    expect(
      await form.findByText(/Alert rules need an admin sign-in.*Session expired/),
    ).toBeVisible();
    expect(machine).toHaveValue('10.5');
    fireEvent.click(save);

    expect(await form.findByText(/^Saved\. The rules apply/)).toBeVisible();
    expect(form.queryByLabelText('archived')).toBeNull();
    expect(fleet).toHaveValue('');
    expect(disk).toHaveValue('0');
    expect(machine).toHaveValue('10.5');
    expect(requestBodies('PUT', route)).toEqual([{ thresholds }, { thresholds }]);
  });

  it('shows a load error without offering a blank budget form', async () => {
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/notify') return Response.json({ approvalDelaySeconds: 30, channels: [] });
      if (path === '/api/alerts/settings') {
        return Response.json({ error: 'Rules unavailable' }, { status: 503 });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<NotificationsView />);
    const rules = within(await screen.findByRole('region', { name: 'Alert rules and budgets' }));
    expect(await rules.findByRole('alert')).toHaveTextContent('Rules unavailable');
    expect(rules.queryByRole('button', { name: 'Save alert rules' })).toBeNull();
  });
});
