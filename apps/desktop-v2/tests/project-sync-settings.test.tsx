// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const http = vi.hoisted(() => vi.fn());
const projectHttp = vi.hoisted(() => vi.fn(() => http));
vi.mock('../src/engine-http', () => ({ projectHttp }));
vi.mock('../src/desktop-i18n', () => ({
  useDesktopText: () => ({
    // Mirror the real catalog's {{var}} interpolation so defaultValue
    // templates render like production.
    t: (_key: string, options?: { defaultValue?: string } & Record<string, unknown>) => {
      let value = options?.defaultValue ?? _key;
      for (const [key, val] of Object.entries(options ?? {})) {
        value = value.replaceAll(`{{${key}}}`, String(val));
      }
      return value;
    },
  }),
}));

import { ProjectSyncSettings } from '../src/ProjectSyncSettings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(): { host: HTMLElement; root: ReturnType<typeof createRoot> } {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  return { host, root };
}

it('shows enrollment guidance and no scheduling control when unbound', async () => {
  http.mockResolvedValue({ bound: false, autoStart: false });
  const { host, root } = mount();
  try {
    await act(async () => root.render(<ProjectSyncSettings projectId="p1" />));
    expect(host.textContent).toContain('No private repository binding');
    // Unbound projects offer no scheduling toggle and carry no secret fields.
    expect(host.querySelector('button')).toBeNull();
    expect(host.querySelector('input')).toBeNull();
  } finally {
    root.unmount();
    host.remove();
  }
});

it('shows the connection, device identity, runner status and scheduling toggle when bound', async () => {
  http.mockResolvedValue({
    bound: true,
    autoStart: true,
    intervalMinutes: 15,
    repository: 'owner/private-state',
    channelId: 'c'.repeat(32),
    replicaId: 'a'.repeat(32),
    accountId: 123,
    runner: { running: true, pid: 4242, startedAt: '2026-12-21T10:00:00.000Z' },
  });
  const { host, root } = mount();
  try {
    await act(async () => root.render(<ProjectSyncSettings projectId="p1" />));
    // The status arrives asynchronously; wait for the scheduling toggle.
    const button = await vi.waitFor(() => {
      const element = host.querySelector('button');
      if (!element) throw new Error('scheduling toggle not rendered yet');
      return element;
    });
    expect(host.textContent).toContain('owner/private-state');
    expect(host.textContent).toContain('Running');
    expect(host.textContent).toContain('15 minutes');
    expect(button.textContent).toContain('Disable startup sync');
    await act(async () => button.click());
    expect(http).toHaveBeenLastCalledWith('/api/project-sync/schedule', 'POST', {
      autoStart: false,
      intervalMinutes: 15,
    });
  } finally {
    root.unmount();
    host.remove();
  }
});

it('remounts per project so scheduling state cannot leak between projects', async () => {
  http.mockResolvedValue({
    bound: true,
    repository: 'owner/private-state',
    replicaId: 'device-1',
    running: true,
    intervalMinutes: 15,
    autoStart: true,
  });
  const { host, root } = mount();
  try {
    await act(async () => root.render(<ProjectSyncSettings projectId="p1" />));
    await vi.waitFor(() => {
      if (!host.querySelector('button')) throw new Error('toggle not rendered yet');
    });
    http.mockClear();
    // p2's status never arrives; a leaking mount would still show p1's toggle.
    http.mockImplementation(() => new Promise(() => {}));
    await act(async () => root.render(<ProjectSyncSettings key="p2" projectId="p2" />));
    expect(projectHttp).toHaveBeenCalledWith('p2');
    expect(host.querySelector('button')).toBeNull();
  } finally {
    root.unmount();
    host.remove();
  }
});

it('does not call a project unbound before its status is known', async () => {
  const { host, root } = mount();
  try {
    http.mockImplementation(() => new Promise(() => {}));
    await act(async () => root.render(<ProjectSyncSettings key="wait" projectId="p1" />));
    expect(host.textContent).not.toContain('No private repository binding');

    http.mockRejectedValue(new Error('engine offline'));
    await act(async () => root.render(<ProjectSyncSettings key="fail" projectId="p1" />));
    await vi.waitFor(() =>
      expect(host.querySelector('[role=alert]')?.textContent).toContain('engine offline'),
    );
    expect(host.textContent).not.toContain('No private repository binding');
  } finally {
    root.unmount();
    host.remove();
  }
});
