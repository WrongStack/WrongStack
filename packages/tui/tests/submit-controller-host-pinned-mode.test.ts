import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findAction, makeHost } from './helpers/submit-controller-host.js';

// A host whose person is not at this terminal (an Agora launch) pins
// `midRunSendMode`, so a message typed during a run is delivered that way
// and the queue / by-the-way / steer picker never opens.
beforeEach(() => {
  vi.clearAllMocks();
});

describe('createSubmitController — host-pinned mid-run send mode', () => {
  it('folds a mid-run message as a btw note without opening the picker when the host pins btw', async () => {
    const h = makeHost({
      statusRef: 'running',
      midRunPicker: true,
      capabilities: { midRunSendMode: 'btw' },
    });
    await h.submit('btw remember the milk');
    expect(findAction(h, 'sendModePickerOpen')).toBeUndefined();
    expect(findAction(h, 'enqueue')).toBeUndefined();
    expect(
      h.actions.some(
        (a) => a.entry?.kind === 'info' && a.entry?.text.includes('Noted (1 pending)'),
      ),
    ).toBe(true);
    expect(h.actionFns['runBlocks']).not.toHaveBeenCalled();
  });

  it('still opens the picker for a busy run when the host pins no mid-run mode', async () => {
    const h = makeHost({
      statusRef: 'running',
      midRunPicker: true,
      capabilities: { midRunSendMode: undefined },
    });
    const pending = h.submit('do this next');
    await new Promise((r) => setTimeout(r, 0));
    const open = findAction(h, 'sendModePickerOpen');
    expect(open).toBeDefined();
    (open?.info?.resolve as ((v: string) => void) | undefined)?.('cancel');
    await pending;
    expect(findAction(h, 'enqueue')).toBeUndefined();
    expect(h.actionFns['runBlocks']).not.toHaveBeenCalled();
  });
});
