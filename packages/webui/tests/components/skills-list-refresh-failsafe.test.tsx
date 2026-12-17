// Bug-hunt r66 (2026-10-07) — SkillsList refresh fail-safe.
// handleRefreshAll set checkingForUpdates(true) fire-and-forget; a lost
// `skills.updated` frame (server restart, socket drop) left the refresh
// spinner stuck until remount. The fail-safe timeout mirrors the protection
// handleExportAll gets from listenOnce's 30s timeout in the same file.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const wsRef = vi.hoisted(() => ({
  current: null as null | {
    checkForUpdates: ReturnType<typeof vi.fn>;
    handlers: Map<string, (msg: unknown) => void>;
  },
}));

function makeClient() {
  const handlers = new Map<string, (msg: unknown) => void>();
  const client = {
    checkForUpdates: vi.fn(),
    on: vi.fn((event: string, handler: (msg: unknown) => void) => {
      handlers.set(event, handler);
    }),
    off: vi.fn((event: string) => {
      handlers.delete(event);
    }),
    send: vi.fn(),
    handlers,
  };
  return client;
}

vi.mock('@/hooks/useWebSocket', () => ({
  useWebSocket: () => ({ client: wsRef.current }),
}));
vi.mock('@/i18n', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
  i18n: { language: 'en' },
}));
vi.mock('@/lib/view-navigation', () => ({ showPanel: vi.fn() }));
vi.mock('../../src/components/SidePanel/SkillCreateDialog.js', () => ({
  SkillCreateDialog: () => null,
  useSkillCreateForm: () => ({ createModalOpen: false, setCreateModalOpen: vi.fn() }),
}));
vi.mock('../../src/components/SidePanel/SkillInstallDialog.js', () => ({
  SkillInstallDialog: () => null,
  useSkillInstallForm: () => ({ installModalOpen: false, setInstallModalOpen: vi.fn() }),
}));
vi.mock('../../src/components/SidePanel/use-skills-one-shot.js', () => ({
  useSkillsOneShotListener: () => vi.fn(),
}));

import { SkillsList } from '../../src/components/SidePanel/SkillsList.js';

describe('SkillsList refresh fail-safe (lost skills.updated frame)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    wsRef.current = makeClient();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('renders the shadowed profile copy independently of its project namesake', () => {
    render(<SkillsList />);
    const project = {
      name: 'demo',
      source: 'project',
      path: '/project/demo/SKILL.md',
      description: 'Project copy',
      scope: [],
      trigger: '',
      sourceUrl: '',
      ref: '',
      version: '',
    };
    const profile = {
      ...project,
      source: 'user',
      path: '/profile/demo/SKILL.md',
      description: 'Profile copy',
    };
    act(() =>
      wsRef.current?.handlers.get('skills.list')?.({
        payload: { enabled: true, skills: [project], shadowed: [profile] },
      }),
    );
    expect(screen.getAllByText('demo')).toHaveLength(2);
    fireEvent.click(screen.getByText('Profile copy'));
    expect(screen.getByText('Profile copy').closest('button')?.className).toContain(
      'bg-primary/10',
    );
    expect(screen.getByText('Project copy').closest('button')?.className).not.toContain(
      'bg-primary/10',
    );
  });

  it('counts search matches before applying a source filter and identifies foreign tools', () => {
    render(<SkillsList />);
    const skills = ['project', 'user', 'foreign', 'bundled'].map((source) => ({
      name: source,
      source,
      path: `/${source}/SKILL.md`,
      trigger: '',
      scope: [],
      description: source === 'bundled' ? 'other' : 'matched',
      originTool: source === 'foreign' ? 'cursor' : undefined,
    }));
    act(() => wsRef.current?.handlers.get('skills.list')?.({ payload: { enabled: true, skills } }));
    fireEvent.change(screen.getByPlaceholderText('activity:skillsList.searchPlaceholder'), {
      target: { value: 'matched' },
    });
    fireEvent.click(screen.getByRole('button', { name: /scopeProject/ }));
    expect(screen.getByRole('button', { name: /action.all/ }).textContent).toContain('(3)');
    expect(screen.getByRole('button', { name: /scopeGlobal/ }).textContent).toContain('(1)');
    expect(screen.getByRole('button', { name: /scopeBundled/ }).textContent).toContain('(0)');
    fireEvent.click(screen.getByRole('button', { name: /scopeForeign/ }));
    expect(screen.getByText(/cursor/i)).toBeTruthy();
  });

  function clickRefresh(): void {
    // t() returns the key in this harness — the button title is the stable handle.
    const refresh = screen.getByTitle('activity:skillsList.checkUpdatesTitle');
    fireEvent.click(refresh);
  }

  it('requests fresh disk discovery on opening the catalog and checking for updates', () => {
    const client = makeClient();
    wsRef.current = client;
    render(<SkillsList />);
    expect(client.checkForUpdates).not.toHaveBeenCalled();
    clickRefresh();
    const lists = client.send.mock.calls.filter(([msg]) => msg.type === 'skills.list');
    expect(lists).toHaveLength(2);
    for (const [msg] of lists) expect(msg.payload.refresh).toBe(true);
    expect(client.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  function showAvailable() {
    render(<SkillsList />);
    clickRefresh();
    const requestId = wsRef.current?.checkForUpdates.mock.calls[0]?.[2];
    act(() =>
      wsRef.current?.handlers.get('skills.updated')?.({
        payload: {
          requestId,
          success: true,
          error: null,
          available: [
            { name: 'demo', scope: 'project', oldRef: 'main', newRef: 'main' },
            { name: 'demo', scope: 'user', oldRef: 'main', newRef: 'main' },
          ],
        },
      }),
    );
    const button = screen.getByTitle('activity:skillsList.checkUpdatesTitle');
    expect(button.textContent).toBe('2');
    return button;
  }

  it('labels both available copies and does not restore a badge after a timed-out recheck', () => {
    const button = showAvailable();
    const status = screen.getByRole('status').textContent;
    expect(status).toContain('scopeProject');
    expect(status).toContain('scopeGlobal');
    clickRefresh();
    act(() => {
      vi.advanceTimersByTime(31_000);
    });
    expect(button.textContent).toBe('');
    expect(screen.getByRole('status').textContent).toContain('updateFailed');
  });

  it.each(['skills.updated', 'skills.edited', 'skills.installed', 'skills.uninstalled'])(
    'invalidates the report only after a successful %s mutation',
    (event) => {
      const button = showAvailable();
      const notify = (success: boolean) =>
        act(() =>
          wsRef.current?.handlers.get(event)?.({
            payload: { requestId: 'other', success, updated: success ? [{ name: 'demo' }] : [] },
          }),
        );
      notify(false);
      expect(button.textContent).toBe('2');
      notify(true);
      expect(button.textContent).toBe('');
      expect(screen.queryByRole('status')).toBeNull();
    },
  );

  it('ignores a check that finishes after the installation has changed', () => {
    render(<SkillsList />);
    clickRefresh();
    const requestId = wsRef.current?.checkForUpdates.mock.calls[0]?.[2];
    act(() => wsRef.current?.handlers.get('skills.uninstalled')?.({ payload: { success: true } }));
    act(() =>
      wsRef.current?.handlers.get('skills.updated')?.({
        payload: { requestId, success: true, available: [{ name: 'demo', scope: 'project' }] },
      }),
    );
    expect(screen.queryByRole('status')).toBeNull();
    expect(
      screen.getByTitle('activity:skillsList.checkUpdatesTitle').hasAttribute('disabled'),
    ).toBe(false);
  });

  it('fail-safe clears the spinner when the skills.updated frame never arrives', async () => {
    render(<SkillsList />);
    clickRefresh();
    expect(wsRef.current?.checkForUpdates).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    const refresh = screen.getByTitle('activity:skillsList.checkUpdatesTitle');
    expect((refresh as HTMLButtonElement).disabled).toBe(false);
  });

  it('unmount during a pending refresh clears the fail-safe timer', async () => {
    const { unmount } = render(<SkillsList />);
    clickRefresh();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('identifies unchecked imports without claiming that they are up to date', async () => {
    render(<SkillsList />);
    clickRefresh();
    await act(async () => {
      wsRef.current?.handlers.get('skills.updated')?.({
        payload: {
          requestId: wsRef.current?.checkForUpdates.mock.calls[0]?.[2],
          success: true,
          error: null,
          unchecked: [{ name: 'local-example', scope: 'user' }],
          unchanged: [],
          available: [],
          errors: [],
        },
      });
    });
    expect(screen.getByText(/local-example/).textContent).toContain('unchecked');
    expect(screen.queryByText(/upToDateLabel/)).toBeNull();
  });

  it('CONTROL: a real skills.updated frame clears the spinner immediately', async () => {
    render(<SkillsList />);
    clickRefresh();
    const handler = wsRef.current?.handlers.get('skills.updated');
    expect(handler).toBeDefined();
    await act(async () => {
      handler?.({
        payload: {
          requestId: wsRef.current?.checkForUpdates.mock.calls[0]?.[2],
          success: true,
          error: null,
          available: [{ name: 'example', scope: 'project' }],
          unchanged: [],
          errors: [],
        },
      });
    });
    const refresh = screen.getByTitle('activity:skillsList.checkUpdatesTitle');
    expect((refresh as HTMLButtonElement).disabled).toBe(false);
  });
});
