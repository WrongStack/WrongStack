import { pendingUserBtwInstructions, setUserBtwInstruction } from '@wrongstack/core/agent';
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

  it('keeps the message as the user instruction the run must read before it ends', async () => {
    const h = makeHost({ statusRef: 'running', capabilities: { midRunSendMode: 'btw' } });
    await h.submit('also check the error path');
    expect(pendingUserBtwInstructions(h.ctx as never).map((note) => note.text)).toEqual([
      'also check the error path',
    ]);
  });

  it('queues a message with an image, which a note cannot carry', async () => {
    const h = makeHost({ statusRef: 'running', capabilities: { midRunSendMode: 'btw' } });
    const image = {
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: 'AA' },
    };
    h.builder.submit.mockResolvedValueOnce([{ type: 'text', text: 'look' }, image] as never);
    await h.submit('look at [image #1, PNG]');
    expect(findAction(h, 'enqueue')?.item?.['blocks']).toContainEqual(image);
    expect(pendingUserBtwInstructions(h.ctx as never)).toEqual([]);
  });

  it('queues the message when too many notes wait already', async () => {
    const h = makeHost({ statusRef: 'running', capabilities: { midRunSendMode: 'btw' } });
    for (let i = 0; i < 20; i++) setUserBtwInstruction(h.ctx as never, `n${i}`, `note ${i}`);
    await h.submit('one too many');
    expect(findAction(h, 'enqueue')?.item?.['displayText']).toBe('one too many');
    expect(pendingUserBtwInstructions(h.ctx as never)).toHaveLength(20);
  });

  it('sends a turn when the run ends while the note is prepared', async () => {
    const h = makeHost({ statusRef: 'running', capabilities: { midRunSendMode: 'btw' } });
    h.attachments.expand.mockImplementationOnce(async () => {
      h.refs['activeController']!.current = null;
      h.stateRef.current = { ...h.stateRef.current, status: 'idle' } as never;
      return [{ type: 'text', text: 'pasted' }];
    });
    await h.submit('use [pasted #1, 2 lines]');
    expect(pendingUserBtwInstructions(h.ctx as never)).toEqual([]);
    expect(h.actionFns['runBlocks']).toHaveBeenCalledTimes(1);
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
