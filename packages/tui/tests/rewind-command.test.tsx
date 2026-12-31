import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';
import { useCoreTuiCommands } from '../src/hooks/use-core-tui-commands.js';

vi.mock('@wrongstack/tools', () => ({ getProcessRegistry: () => ({ killAll: vi.fn() }) }));

interface Command {
  name: string;
  run(args: string): Promise<{ message?: string }>;
}

async function mountRewind() {
  const commands = new Map<string, Command>();
  const handleRewindTo = vi.fn().mockResolvedValue({});
  const handleRewindRedo = vi.fn().mockResolvedValue(null);
  const dispatch = vi.fn();
  function Harness() {
    useCoreTuiCommands({
      agent: { ctx: { projectRoot: process.cwd(), eventSessionId: () => 'test' } },
      slashRegistry: {
        get: (name: string) => commands.get(name),
        ownerOf: () => 'core',
        register: (command: Command) => commands.set(command.name, command),
        unregister: (name: string) => commands.delete(name),
      },
      boardFocusRef: { current: null },
      stateRef: { current: { buffer: '', checkpoints: [{ promptIndex: 0 }] } },
      handleRewindTo,
      handleRewindRedo,
      dispatch,
    } as unknown as Parameters<typeof useCoreTuiCommands>[0]);
    return null;
  }
  const view = render(<Harness />);
  const rewind = await vi.waitFor(() => {
    const command = commands.get('rewind');
    if (!command) throw new Error('Waiting for /rewind registration');
    return command;
  });
  return { rewind, handleRewindTo, handleRewindRedo, dispatch, unmount: view.unmount };
}

describe('TUI /rewind shortcuts', () => {
  it('rejects partial, ambiguous and unsafe indices without starting recovery', async () => {
    const { rewind, handleRewindTo, handleRewindRedo, dispatch, unmount } = await mountRewind();
    try {
      for (const input of [
        '2 preview',
        '2 --files',
        '2.5',
        '2x',
        '2oops',
        'redo extra',
        '-1',
        '0x10',
        '9007199254740993',
      ]) {
        const result = await rewind.run(input);
        expect(handleRewindTo, input).not.toHaveBeenCalled();
        expect(result.message).toContain('/rewind');
      }
      expect(handleRewindRedo).not.toHaveBeenCalled();
      expect(dispatch).not.toHaveBeenCalled();
    } finally {
      unmount();
    }
  });

  it('keeps the timeline, exact checkpoint and redo shortcuts distinct', async () => {
    const { rewind, handleRewindTo, handleRewindRedo, dispatch, unmount } = await mountRewind();
    try {
      await rewind.run('  ');
      expect(dispatch).toHaveBeenCalledWith({ type: 'rewindOverlayOpen' });
      expect(handleRewindTo).not.toHaveBeenCalled();
      await rewind.run(' 0 ');
      expect(handleRewindTo).toHaveBeenCalledExactlyOnceWith(0);
      await rewind.run('2');
      expect(handleRewindTo).toHaveBeenNthCalledWith(2, 2);
      expect(handleRewindRedo).not.toHaveBeenCalled();
      await rewind.run(' REDO ');
      expect(handleRewindRedo).toHaveBeenCalledOnce();
      expect(handleRewindTo).toHaveBeenCalledTimes(2);
    } finally {
      unmount();
    }
  });
});
