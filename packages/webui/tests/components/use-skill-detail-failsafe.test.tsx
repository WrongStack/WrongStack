/**
 * Regression guard: the skill save/uninstall/update-check ws exchanges must
 * be failure-safe. `handleSaveEdit` and `handleUninstallSkill` register one-shot
 * ack handlers; a lost reply (server restart, socket drop) or a throwing send
 * used to leave `editSaving`/`uninstalling` stuck true forever with the
 * listener leaked (bug-hunt r64, 2026-10-07). Both exchanges now carry a
 * 15s fail-safe timeout and a throw guard, mirroring the content fetch's own
 * timeout protection in the same hook. `handleCheckForUpdates` had the same
 * fire-and-forget hole for the `skills.updated` frame (bug-hunt r4,
 * 2026-12-06): it now carries a 30s fail-safe matching SkillsList's refresh
 * protection for that same frame, cancelled on reply/unmount.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSkillDetail } from '../../src/components/use-skill-detail.js';
import { useUIStore } from '../../src/stores/ui-store.js';

const wsRef = vi.hoisted(() => ({
  current: { client: undefined as undefined | Record<string, unknown> },
}));

vi.mock('@/hooks/useWebSocket', () => ({
  useWebSocket: () => wsRef.current,
}));

vi.mock('@/lib/view-navigation', () => ({
  showPanel: vi.fn(),
}));

const skill = {
  name: 'demo-skill',
  description: 'demo',
  version: '1.0.0',
  source: 'project',
  sourceUrl: 'github:demo/repo',
  ref: 'main',
  path: '/skills/demo',
  trigger: 'demo',
  scope: ['demo'],
};

const original = '# Original\r\n\r\nBody\r\n';

function makeClient(
  editSkillImpl?: (name: string, body: string, expectedBody?: string, requestId?: string) => void,
) {
  const registered: Record<string, (msg: unknown) => void> = {};
  const client = {
    on: vi.fn((event: string, handler: (msg: unknown) => void) => {
      registered[event] = handler;
    }),
    off: vi.fn((event: string) => {
      delete registered[event];
    }),
    send: vi.fn((_msg: { type: string; payload?: { requestId?: string } }) => true),
    editSkill: vi.fn(editSkillImpl),
    uninstallSkill: vi.fn(),
    checkForUpdates: vi.fn((_name?: string, _global?: boolean, _requestId?: string) => {}),
  };
  const reads = () => client.send.mock.calls.filter(([msg]) => msg.type === 'skills.content');
  const readId = () => reads().at(-1)?.[0].payload?.requestId;
  const reply = (body: string, fields: Record<string, unknown> = {}) =>
    act(() => {
      registered['skills.content']?.({
        payload: {
          ...skill,
          body,
          requestId: readId(),
          relatedFiles: [],
          references: [],
          ...fields,
        },
      });
    });
  return { client, registered, reads, readId, reply };
}

async function renderSkillHook(client: Record<string, unknown>) {
  wsRef.current.client = client;
  useUIStore.setState({
    skillsState: {
      selectedSkill: skill,
      navHistory: [skill],
      historyIndex: 0,
      knownRefs: {},
      updateAvailableCount: 0,
    },
  } as never);
  const rendered = renderHook(() => useSkillDetail({}));
  await act(async () => {
    rendered.result.current.setEditContent('new body');
  });
  return { result: rendered.result, unmount: rendered.unmount };
}

describe('useSkillDetail — save/uninstall exchanges are failure-safe', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    useUIStore.setState({ skillsState: undefined } as never);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts only the current read across navigation, including a return to the same skill', async () => {
    const h = makeClient();
    const { result } = await renderSkillHook(h.client);
    const first = h.readId();
    const select = (source: string) =>
      act(() => {
        useUIStore.getState().setSkillsState({
          ...useUIStore.getState().skillsState,
          selectedSkill: { ...skill, source },
        });
      });
    select('user');
    const second = h.readId();
    select('project');
    h.reply('old', { requestId: first });
    h.reply('', { requestId: second, error: 'late error' });
    h.reply('wrong scope', { source: 'user' });
    h.reply('wrong name', { name: 'other' });
    expect(result.current.contentLoading).toBe(true);
    expect(result.current.contentError).toBeNull();
    expect(result.current.skillContent).toBeNull();
    expect(h.readId()).toEqual(expect.any(String));
    expect(h.readId()).not.toBe(first);
    h.reply('current');
    h.reply('duplicate');
    expect(result.current.skillContent?.body).toBe('current');
  });

  it('saves against the exact read body and retains the edit on conflict', async () => {
    const h = makeClient();
    const { result } = await renderSkillHook(h.client);
    act(() => result.current.handleSaveEdit());
    expect(h.client.editSkill).not.toHaveBeenCalled();
    h.reply(original);
    act(() => result.current.handleStartEdit());
    act(() => result.current.setEditContent('mine'));
    act(() => result.current.handleSaveEdit());
    expect(h.client.editSkill).toHaveBeenCalledWith(
      skill.name,
      'mine',
      original,
      expect.any(String),
      { source: skill.source, path: skill.path },
    );
    const requestId = h.client.editSkill.mock.calls[0]?.[3];
    act(() => {
      h.registered['skills.edited']?.({ payload: { requestId: 'old', success: true } });
    });
    expect(result.current.editSaving).toBe(true);
    act(() => {
      h.registered['skills.edited']?.({
        payload: { requestId, success: false, error: 'changed on disk' },
      });
    });
    expect(result.current.editError).toBe('changed on disk');
    expect(result.current.editMode).toBe(true);
    expect(result.current.editContent).toBe('mine');
    expect(h.reads()).toHaveLength(1);
  });

  it('reloads instructions after the matching update, ignoring unrelated replies', async () => {
    const h = makeClient();
    const { result } = await renderSkillHook(h.client);
    h.reply(original);
    const before = h.readId();
    act(() => result.current.handleCheckForUpdates());
    const requestId = h.client.checkForUpdates.mock.calls[0]?.[2];
    const updated = [{ name: skill.name, oldRef: 'main', newRef: 'main' }];
    act(() => {
      h.registered['skills.updated']?.({ payload: { requestId: 'other', success: true, updated } });
    });
    expect(result.current.checkingForUpdates).toBe(true);
    expect(h.reads()).toHaveLength(1);
    act(() => {
      h.registered['skills.updated']?.({
        payload: { requestId, success: true, available: [{ ...updated[0], scope: skill.source }] },
      });
    });
    expect(result.current.updateResult?.available).toHaveLength(1);
    expect(h.reads()).toHaveLength(1);
    expect(h.client.send).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'skills.update' }),
    );
    act(() => result.current.handleApplyUpdate());
    const apply = h.client.send.mock.calls.at(-1)?.[0];
    const applyId = apply?.payload?.requestId;
    if (!applyId) throw new Error('Expected a correlated apply request');
    expect(applyId).not.toBe(requestId);
    expect(apply).toMatchObject({
      type: 'skills.update',
      payload: { name: skill.name, global: false },
    });
    act(() => {
      h.registered['skills.updated']?.({
        payload: { requestId: applyId, success: true, updated },
      });
    });
    expect(h.reads()).toHaveLength(2);
    expect(h.readId()).not.toBe(before);
    expect(result.current.skillContent).toBeNull();
    h.reply('updated');
    expect(result.current.skillContent?.body).toBe('updated');
  });

  it('ignores a timed-out read even after retrying the same document', async () => {
    const h = makeClient();
    const { result } = await renderSkillHook(h.client);
    const first = h.readId();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_001);
    });
    expect(result.current.contentError).toBeTruthy();
    act(() => result.current.reloadContent());
    h.reply('old', { requestId: first });
    expect(result.current.contentLoading).toBe(true);
    h.reply('new');
    expect(result.current.skillContent?.body).toBe('new');
    expect(result.current.contentError).toBeNull();
  });

  async function renderEditor(h: ReturnType<typeof makeClient>) {
    const rendered = await renderSkillHook(h.client);
    h.reply(original);
    act(() => rendered.result.current.handleStartEdit());
    act(() => rendered.result.current.setEditContent('new body'));
    return rendered;
  }

  it('keeps the original save baseline when reopening a draft after another writer saved', async () => {
    const h = makeClient();
    const editor = await renderEditor(h);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5001);
    });
    editor.unmount();
    const { result } = await renderSkillHook(h.client);
    h.reply('another writer');
    act(() => result.current.handleStartEdit());
    expect(result.current.draftRestored).toBe(true);
    expect(result.current.editContent).toBe('new body');
    act(() => result.current.handleSaveEdit());
    expect(h.client.editSkill).toHaveBeenCalledWith(
      skill.name,
      'new body',
      original,
      expect.any(String),
      { source: skill.source, path: skill.path },
    );
    act(() => {
      h.registered['skills.edited']?.({
        payload: {
          requestId: h.client.editSkill.mock.calls[0]?.[3],
          success: false,
          error: 'changed on disk',
        },
      });
    });
    expect(result.current.editContent).toBe('new body');
    act(() => result.current.handleDiscardDraft());
    expect(result.current.editContent).toBe('another writer');
    expect(result.current.editError).toBeNull();
    act(() => result.current.setEditContent('reconciled'));
    act(() => result.current.handleSaveEdit());
    expect(h.client.editSkill).toHaveBeenLastCalledWith(
      skill.name,
      'reconciled',
      'another writer',
      expect.any(String),
      { source: skill.source, path: skill.path },
    );
  });

  it.each([{ source: 'user' }, { path: '/another-project/demo' }])(
    'isolates same-name drafts by document: %o',
    async (other) => {
      const h = makeClient();
      const editor = await renderEditor(h);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5001);
      });
      editor.unmount();
      const view = await renderSkillHook(h.client);
      act(() => {
        const store = useUIStore.getState();
        store.setSkillsState({ ...store.skillsState, selectedSkill: { ...skill, ...other } });
      });
      h.reply('another file', other);
      act(() => view.result.current.handleStartEdit());
      expect(view.result.current.editContent).toBe('another file');
      expect(view.result.current.draftRestored).toBe(false);
      act(() => view.result.current.handleCancelEdit());
      view.unmount();
      const { result } = await renderSkillHook(h.client);
      h.reply(original);
      act(() => result.current.handleStartEdit());
      expect(result.current.editContent).toBe('new body');
    },
  );

  it('save: a throwing editSkill removes the handler and clears editSaving', async () => {
    const h = makeClient(() => {
      throw new Error('boom');
    });
    const { registered } = h;
    const { result } = await renderEditor(h);
    let caught: unknown;
    await act(async () => {
      try {
        result.current.handleSaveEdit();
      } catch (err) {
        caught = err;
      }
    });
    expect(caught).toBeUndefined();
    expect(registered['skills.edited']).toBeUndefined();
    expect(result.current.editSaving).toBe(false);
    expect(result.current.editError).toContain('boom');
  });

  it('save: a never-acked save fires the fail-safe and removes the handler', async () => {
    const h = makeClient();
    const { registered } = h;
    const { result } = await renderEditor(h);
    await act(async () => {
      result.current.handleSaveEdit();
    });
    expect(registered['skills.edited']).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(registered['skills.edited']).toBeUndefined();
    expect(result.current.editSaving).toBe(false);
  });

  it('save: happy ack cleans up by itself', async () => {
    const h = makeClient();
    const { registered } = h;
    const { result } = await renderEditor(h);
    await act(async () => {
      result.current.handleSaveEdit();
    });
    expect(registered['skills.edited']).toBeDefined();
    await act(async () => {
      registered['skills.edited']?.({
        payload: { requestId: h.client.editSkill.mock.calls[0]?.[3], success: true, error: null },
      });
    });
    expect(registered['skills.edited']).toBeUndefined();
    expect(result.current.editSaving).toBe(false);
    expect(result.current.editMode).toBe(false);
    expect(h.reads()).toHaveLength(2);
  });

  it('uninstall: a throwing uninstallSkill removes the handler and clears uninstalling', async () => {
    const registered: Record<string, (msg: unknown) => void> = {};
    const client = {
      on: vi.fn((event: string, handler: (msg: unknown) => void) => {
        registered[event] = handler;
      }),
      off: vi.fn((event: string) => {
        delete registered[event];
      }),
      send: vi.fn(),
      editSkill: vi.fn(),
      uninstallSkill: vi.fn(() => {
        throw new Error('boom');
      }),
    };
    wsRef.current.client = client;
    const { result } = await renderSkillHook(client as Record<string, unknown>);
    await act(async () => {
      await result.current.handleUninstallSkill(skill);
    });
    expect(registered['skills.uninstalled']).toBeUndefined();
    expect(result.current.uninstalling).toBe(false);
    expect(result.current.editError).toContain('boom');
  });

  it('uninstall: a never-acked uninstall fires the fail-safe', async () => {
    const { client, registered } = makeClient();
    const { result } = await renderSkillHook(client);
    await act(async () => {
      await result.current.handleUninstallSkill(skill);
    });
    expect(registered['skills.uninstalled']).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(registered['skills.uninstalled']).toBeUndefined();
    expect(result.current.uninstalling).toBe(false);
  });
});

describe('useSkillDetail — update check is failure-safe (lost skills.updated frame)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    useUIStore.setState({ skillsState: undefined } as never);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a never-arriving skills.updated frame fires the fail-safe and surfaces an error', async () => {
    const { client } = makeClient();
    const { result } = await renderSkillHook(client);
    await act(async () => {
      result.current.handleCheckForUpdates();
    });
    expect(client.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(result.current.checkingForUpdates).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(result.current.checkingForUpdates).toBe(false);
    expect(result.current.updateResult?.errors?.length).toBeGreaterThan(0);
  });

  it('a throwing checkForUpdates clears the spinner and surfaces the error', async () => {
    const { client } = makeClient();
    client.checkForUpdates.mockImplementation(() => {
      throw new Error('boom');
    });
    const { result } = await renderSkillHook(client);
    let caught: unknown;
    await act(async () => {
      try {
        result.current.handleCheckForUpdates();
      } catch (err) {
        caught = err;
      }
    });
    expect(caught).toBeUndefined();
    expect(result.current.checkingForUpdates).toBe(false);
    expect(result.current.updateResult?.errors?.[0]?.error).toContain('boom');
  });

  it('a real reply cancels the fail-safe so a late timeout cannot overwrite it', async () => {
    const { client, registered } = makeClient();
    const { result } = await renderSkillHook(client);
    await act(async () => {
      result.current.handleCheckForUpdates();
    });
    await act(async () => {
      registered['skills.updated']?.({
        payload: {
          requestId: client.checkForUpdates.mock.calls[0]?.[2],
          success: true,
          error: null,
          updated: [],
          unchanged: ['demo-skill'],
          errors: [],
        },
      });
    });
    expect(result.current.checkingForUpdates).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(result.current.updateResult?.unchanged).toEqual(['demo-skill']);
    expect(result.current.updateResult?.errors).toEqual([]);
  });

  it('unmount during a pending check clears the fail-safe timer', async () => {
    const { client } = makeClient();
    const { result, unmount } = await renderSkillHook(client);
    await act(async () => {
      result.current.handleCheckForUpdates();
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
