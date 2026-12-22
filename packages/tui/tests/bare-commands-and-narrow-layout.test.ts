import { describe, expect, it, vi } from 'vitest';
import type { Settings } from '../src/app-settings-type.js';
import { resolveAppSidebarLayout } from '../src/app-ui-state.js';
import { EMPTY_KEY } from '../src/components/input.js';
import { SETTINGS_FIELD_COUNT } from '../src/components/settings-picker-constants.js';
import { settingsPageKeyField } from '../src/components/settings-picker-sections.js';
import { createPsSlashCommand } from '../src/ps-slash.js';
import { createQueueSlashCommand } from '../src/queue-slash.js';
import { createRunBlocksController } from '../src/run-blocks-controller.js';
import { createTestState } from './helpers/create-test-state.js';

describe('bare /ps and /queue', () => {
  it('open their panel, while a typed form or a host without one prints text', async () => {
    const open = vi.fn(() => true);
    const queueDeps = { getQueue: () => [], clear: () => {}, deleteAt: () => {} };
    for (const cmd of [
      createPsSlashCommand(open),
      createQueueSlashCommand({ ...queueDeps, onOpenPanel: open }),
    ]) {
      open.mockClear();
      expect(await cmd.run('', {} as never)).toEqual({ message: '' });
      expect(open).toHaveBeenCalledOnce();
      expect((await cmd.run('list', {} as never))?.message).not.toBe('');
      expect(open).toHaveBeenCalledOnce();
    }
    expect((await createPsSlashCommand(() => false).run('', {} as never))?.message).not.toBe('');
    expect((await createQueueSlashCommand(queueDeps).run('', {} as never))?.message).not.toBe('');
  });
});

describe('sidebar on a narrow terminal', () => {
  const layout = (cols: number, settings = {}, state = createTestState()) =>
    resolveAppSidebarLayout(state, cols, settings as Settings, false);

  it('leaves the columns to the chat when it would only show the summary', () => {
    for (const cols of [80, 90, 99]) {
      expect(layout(cols)).toMatchObject({ sidebarWidth: 0, mainColumnWidth: cols });
    }
    expect(layout(100).sidebarWidth).toBe(25);
  });

  it('still opens for a panel the user placed there', () => {
    const placed = layout(80, { panelPositions: { todos: 'sidebar' } });
    expect(placed.panelPositions.todos).toBe('sidebar');
    expect(placed.sidebarWidth).toBe(20);
  });
});

describe('settings page keys', () => {
  it('jump by a page and stop at both ends', () => {
    const last = SETTINGS_FIELD_COUNT - 1;
    expect(settingsPageKeyField(20, { ...EMPTY_KEY, pageUp: true })).toBe(10);
    expect(settingsPageKeyField(3, { ...EMPTY_KEY, pageUp: true })).toBe(0);
    expect(settingsPageKeyField(20, { ...EMPTY_KEY, pageDown: true })).toBe(30);
    expect(settingsPageKeyField(last - 2, { ...EMPTY_KEY, pageDown: true })).toBe(last);
    expect(settingsPageKeyField(20, { ...EMPTY_KEY, home: true })).toBe(0);
    expect(settingsPageKeyField(20, { ...EMPTY_KEY, end: true })).toBe(last);
    expect(settingsPageKeyField(20, EMPTY_KEY)).toBeUndefined();
  });
});

describe('failed run card', () => {
  async function failedRun(emitted: { description: string; sessionId?: string } | null) {
    const listeners = new Set<(e: unknown) => void>();
    const dispatch = vi.fn();
    const cell = <T>(current: T) => ({ current });
    const run = createRunBlocksController({
      capabilities: {
        agent: {
          events: {
            on: (_name: string, fn: (e: unknown) => void) => {
              listeners.add(fn);
              return () => listeners.delete(fn);
            },
          },
          ctx: {
            meta: {},
            session: { id: 'leader' },
            provider: { id: 'fake', capabilities: { vision: false } },
            model: 'm',
          },
          run: async () => {
            if (emitted) for (const fn of listeners) fn(emitted);
            return {
              status: 'failed',
              iterations: 0,
              error: { severity: 'warning', describe: () => 'fake HTTP 401: bad key' },
            };
          },
        },
      },
      refs: {
        sessionGeneration: cell(1),
        activeRunGeneration: cell(0),
        activeRunSettled: cell(Promise.resolve()),
        activeController: cell(null),
        interrupts: cell(0),
        assistantCommitted: cell(false),
        streamingText: cell(''),
        streamSegments: cell([]),
        pendingDelta: cell(''),
        flushTimer: cell(null),
        chime: cell(false),
        state: cell({ queue: [] }),
      },
      dispatch,
    } as never);
    await run([{ type: 'text', text: 'hi' }]);
    const errors = dispatch.mock.calls
      .map(([action]) => action.entry)
      .filter((entry) => entry?.kind === 'error')
      .map((entry) => entry.text);
    return { errors, listening: listeners.size };
  }

  it('is not repeated when the provider error already has its own card', async () => {
    const shown = await failedRun({ description: 'fake HTTP 401: bad key', sessionId: 'leader' });
    expect(shown).toEqual({ errors: [], listening: 0 });
  });

  it('stays for any other failure, without a severity label', async () => {
    const card = ['Failed: fake HTTP 401: bad key'];
    expect((await failedRun(null)).errors).toEqual(card);
    expect((await failedRun({ description: 'another problem' })).errors).toEqual(card);
    const subagent = { description: 'fake HTTP 401: bad key', sessionId: 'subagent' };
    expect((await failedRun(subagent)).errors).toEqual(card);
  });
});
