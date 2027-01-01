import { pendingUserBtwInstructions } from '@wrongstack/core/agent';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findAction, makeHost } from './helpers/submit-controller-host.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createSubmitController — stale session & live status guards', () => {
  it('drops a plain submission if sessionGeneration increments while suspended', async () => {
    let releaseSdd!: (value: string | null) => void;
    const sddGate = new Promise<string | null>((resolve) => {
      releaseSdd = resolve;
    });
    const h = makeHost({
      capabilities: { getSDDContext: vi.fn(() => sddGate) },
    });

    const pending = h.submit('stale prompt from old session');
    await Promise.resolve();
    h.refs['sessionGeneration']!.current = 1;
    releaseSdd(null);
    await pending;

    expect(h.actionFns['runBlocks']).not.toHaveBeenCalled();
    expect(findAction(h, 'addEntry')).toBeUndefined();
  });

  it('drops a mid-run send-mode picker choice if sessionGeneration increments while open', async () => {
    const h = makeHost({ statusRef: 'running', midRunPicker: true });
    const pending = h.submit('queued for old session');
    await vi.waitFor(() => expect(findAction(h, 'sendModePickerOpen')).toBeDefined());

    h.refs['sessionGeneration']!.current = 1;
    const open = findAction(h, 'sendModePickerOpen');
    (open?.info?.resolve as ((v: string) => void) | undefined)?.('queue');
    await pending;

    expect(findAction(h, 'enqueue')).toBeUndefined();
    expect(h.actionFns['runBlocks']).not.toHaveBeenCalled();
  });

  it('routes mid-run bare "continue" through btw instead of continueConfirm when live status is running', async () => {
    const h = makeHost({
      state: { status: 'idle' },
      statusRef: 'running',
      todos: [{ id: 't1', content: 'next item', status: 'pending' }],
      capabilities: { midRunSendMode: 'btw' },
    });

    await h.submit('continue');

    expect(findAction(h, 'continueConfirmOpen')).toBeUndefined();
    expect(pendingUserBtwInstructions(h.ctx as never).map((n) => n.text)).toEqual(['continue']);
    expect(h.ctx.todos[0]?.['status']).toBe('pending');
  });
});
