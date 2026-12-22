// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import type { SlashCommand } from '@wrongstack/contracts/types';
import { SlashCommandRegistry } from '@wrongstack/core/registry';
import { describe, expect, it, vi } from 'vitest';
import { reducer } from '../src/app-reducer.js';
import type { State } from '../src/app-state.js';
import { useSessionSlashCommands } from '../src/hooks/use-session-slash-commands.js';
import { validateAction } from '../src/input-validation.js';

/**
 * `/resume` must open the interactive picker, not print the host's text list.
 *
 * The existing enumeration test (slash-registration-enumeration.test.ts) runs
 * against a hand-rolled fake registry that has no trust tiers and no built-ins
 * loaded, so it asserted the TUI's *intent* and never the outcome: against the
 * REAL registry, with the host's `/sessions` (aliases resume, load) already
 * registered by core, the TUI's bare write was refused as a core-owned-alias
 * collision and every key kept routing to the host's text command — the
 * ten-session gray dump the picker exists to replace.
 */

/**
 * Faithful stand-in for the host command (packages/cli/src/slash-commands/session.ts).
 *
 * A stub, because tui must not import cli. The shape it copies is pinned on the
 * other side by packages/cli/tests/slash-session.test.ts ("exposes name
 * \"sessions\" with backward-compat aliases") — if the host is ever renamed,
 * that test fails first and this file is what it points at.
 */
function makeHostSessionsCommand(): SlashCommand & { calls: string[] } {
  const calls: string[] = [];
  return {
    name: 'sessions',
    aliases: ['resume', 'load'],
    description: 'List, resume, archive, or recover sessions.',
    calls,
    async run(args: string) {
      calls.push(args);
      return { message: 'Recent sessions (10):' };
    },
  };
}

function renderTail(registry: SlashCommandRegistry, dispatch = vi.fn()) {
  const listSessions = vi.fn(async () => [
    { id: 's1', title: 'one', startedAt: '2026-09-01T00:00:00.000Z' },
  ]);
  const opts = {
    agent: { ctx: {} },
    slashRegistry: registry,
    dispatch,
    setMailboxPanelOpen: vi.fn(),
    switchAutonomy: vi.fn(),
    listSessions,
  } as never;
  const view = renderHook(() => useSessionSlashCommands(opts, 'tail'));
  return { view, dispatch, listSessions };
}

describe('/resume routing against the real registry', () => {
  it('keeps typed autonomy commands on the host while bare /autonomy opens the picker', async () => {
    const registry = new SlashCommandRegistry();
    const run = vi.fn(async () => ({ message: 'Autonomy disabled' }));
    registry.register(
      { name: 'autonomy', aliases: ['auto'], description: 'Autonomy', run },
      'core',
    );
    const dispatch = vi.fn();
    const view = renderHook(() =>
      useSessionSlashCommands(
        {
          slashRegistry: registry,
          dispatch,
          switchAutonomy: vi.fn(),
          setMailboxPanelOpen: vi.fn(),
        } as never,
        'mid',
      ),
    );
    try {
      const ctx = {} as never;
      await registry.get('autonomy')!.run('off', ctx);
      expect(run).toHaveBeenCalledWith('off', ctx);
      expect(dispatch).not.toHaveBeenCalled();
      await registry.get('autonomy')!.run('', ctx);
      expect(dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'autonomyPickerOpen' }),
      );
    } finally {
      view.unmount();
    }
  });
  it('claims every key the host command answered to', async () => {
    const registry = new SlashCommandRegistry();
    const host = makeHostSessionsCommand();
    registry.register(host, 'core');

    const { dispatch } = renderTail(registry);

    const picker = registry.get('sessions');
    expect(picker).not.toBe(host);
    expect(registry.get('resume')).toBe(picker);
    expect(registry.get('load')).toBe(picker);

    await picker?.run('');
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'resumePickerOpen' }));
  });

  it('resumes a session by id, with or without its date folder (#491)', async () => {
    const registry = new SlashCommandRegistry();
    const host = makeHostSessionsCommand();
    registry.register(host, 'core');
    const { dispatch, listSessions } = renderTail(registry);
    const row = (id: string, extra = {}) => ({
      id,
      title: `title ${id}`,
      startedAt: '2026-12-10T00:00:00.000Z',
      ...extra,
    });
    listSessions.mockResolvedValue([
      row('2026-12-10/sess_01AAA'),
      row('2026-12-10/sess_01BBB', { live: { pid: 42, clientType: 'tui' } }),
      row('2026-12-11/sess_01BCC', { isCurrent: true }),
    ]);
    const run = async (args: string) => (await registry.get('resume')?.run(args))?.message;

    for (const id of ['2026-12-10/sess_01AAA', 'sess_01AAA', 'sess_01A']) {
      dispatch.mockClear();
      expect(await run(id)).toBeUndefined();
      expect(dispatch.mock.calls).toEqual([
        [
          {
            type: 'resumeRequest',
            sessionId: '2026-12-10/sess_01AAA',
            label: 'title 2026-12-10/sess_01AAA',
          },
        ],
      ]);
    }
    dispatch.mockClear();
    expect(await run('sess_nope')).toContain('Session not found: sess_nope');
    expect(await run('sess_01B')).toContain('Ambiguous session id');
    expect(await run('sess_01BBB')).toContain('pid 42');
    expect(await run('sess_01BCC')).toContain('That is this session');
    expect(dispatch).not.toHaveBeenCalled();
    expect(host.calls).toEqual([]);
  });

  it('delegates text subcommands back to the host command', async () => {
    const registry = new SlashCommandRegistry();
    const host = makeHostSessionsCommand();
    registry.register(host, 'core');

    const { dispatch } = renderTail(registry);

    const res = await registry.get('sessions')?.run('status');
    expect(host.calls).toEqual(['status']);
    expect(res).toEqual({ message: 'Recent sessions (10):' });
    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'resumePickerOpen' }),
    );
  });

  it('restores the host command on unmount', () => {
    const registry = new SlashCommandRegistry();
    const host = makeHostSessionsCommand();
    registry.register(host, 'core');

    const { view } = renderTail(registry);
    view.unmount();

    expect(registry.get('sessions')).toBe(host);
    expect(registry.get('resume')).toBe(host);
  });
});

describe('/project routing against the real registry', () => {
  it('opens the TUI picker for the bare command and leaves the rest to the host', async () => {
    const registry = new SlashCommandRegistry();
    const run = vi.fn(async () => ({ message: 'host' }));
    registry.register(
      { name: 'project', aliases: ['projects'], description: 'Projects', run },
      'core',
    );
    const dispatch = vi.fn();
    const items = [{ key: 'demo', label: 'demo', kind: 'project' }];
    const opts = {
      slashRegistry: registry,
      dispatch,
      getProjectPickerItems: async () => items,
    } as never;
    const view = renderHook(() => useSessionSlashCommands(opts, 'tail'));
    try {
      const ctx = {} as never;
      for (const args of ['', 'switch', 'switch --interactive', 'switch -i']) {
        dispatch.mockClear();
        await registry.get('projects')?.run(args, ctx);
        expect(dispatch).toHaveBeenCalledWith({ type: 'projectPickerOpen', items });
      }
      expect(run).not.toHaveBeenCalled();
      dispatch.mockClear();
      for (const args of ['ls', 'switch ../other', 'switch ../other --name X'])
        await registry.get('project')?.run(args, ctx);
      expect(run.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
        'ls',
        'switch ../other',
        'switch ../other --name X',
      ]);
      expect(dispatch).not.toHaveBeenCalled();
    } finally {
      view.unmount();
    }
  });
});

describe('resumeRequest action', () => {
  it('passes validation, is held in state and cleared', () => {
    const action = { type: 'resumeRequest', sessionId: 's1', label: 'one' } as const;
    expect(validateAction(action).valid).toBe(true);
    expect(validateAction({ type: 'resumeRequest', sessionId: '' } as never).valid).toBe(false);
    const held = reducer({} as State, action);
    expect(held.resumeRequest).toEqual({ sessionId: 's1', label: 'one' });
    expect(reducer(held, { type: 'resumeRequestDone' }).resumeRequest).toBeNull();
  });
});
