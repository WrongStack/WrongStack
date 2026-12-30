import type { Agent } from '@wrongstack/core/agent';
import { render } from 'ink-testing-library';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionRewind } from '../src/hooks/use-session-rewind.js';

const storage = vi.hoisted(() => ({
  restore: vi.fn(),
  prompt: vi.fn(),
  apply: vi.fn(),
}));
vi.mock('@wrongstack/core/storage', () => ({
  DefaultSessionRewinder: class {
    rewindToCheckpoint = storage.restore;
    promptAt = storage.prompt;
  },
  applyRewindToConversation: storage.apply,
  redoLastRewind: vi.fn(),
}));

const conversation = { messages: [], events: [] };
function mount() {
  const session = { id: 's1' };
  const agent = { ctx: { session, state: {}, cwd: process.cwd() } } as unknown as Agent;
  const generation = { current: 0 };
  let recover: ReturnType<typeof useSessionRewind>['handleRewindTo'] | undefined;
  function Harness() {
    recover = useSessionRewind({
      agent,
      liveDirector: () => null,
      sessionGenerationRef: generation,
    }).handleRewindTo;
    return null;
  }
  const view = render(<Harness />);
  if (!recover) throw new Error('Hook did not mount');
  return { recover, session, generation, unmount: view.unmount };
}

beforeEach(() => {
  storage.restore
    .mockReset()
    .mockResolvedValue({ promptText: 'original', revertedFiles: ['a.ts'], errors: [] });
  storage.prompt.mockReset().mockResolvedValue('original');
  storage.apply.mockReset().mockResolvedValue({ conversation });
});

describe('TUI checkpoint restoration', () => {
  it('file-only leaves the live conversation and prompt alone', async () => {
    const { recover, unmount } = mount();
    expect(await recover(0, 'files')).toEqual({ restoredFileCount: 1 });
    expect(storage.restore).toHaveBeenCalledWith('s1', 0);
    expect(storage.apply).not.toHaveBeenCalled();
    expect(storage.prompt).not.toHaveBeenCalled();
    unmount();
  });

  it('conversation-only retrieves the original prompt without reverting files', async () => {
    const { recover, session, unmount } = mount();
    expect(await recover(7, 'conversation')).toEqual({ promptText: 'original', conversation });
    expect(storage.prompt).toHaveBeenCalledWith('s1', 7);
    expect(storage.restore).not.toHaveBeenCalled();
    expect(storage.apply).toHaveBeenCalledWith(
      expect.objectContaining({ session, promptIndex: 7, revertedFiles: [] }),
    );
    unmount();
  });

  it.each(['both', undefined] as const)(
    'combined restoration (%s) records reverted files',
    async (mode) => {
      const { recover, generation, unmount } = mount();
      expect(await recover(4, mode)).toEqual({ promptText: 'original', conversation });
      expect(generation.current).toBe(1);
      expect(storage.restore).toHaveBeenCalledWith('s1', 4);
      expect(storage.apply).toHaveBeenCalledWith(
        expect.objectContaining({ promptIndex: 4, revertedFiles: ['a.ts'] }),
      );
      unmount();
    },
  );

  it('does not cut history after partial file failure or a missing branch prompt', async () => {
    const { recover, unmount } = mount();
    storage.restore.mockResolvedValueOnce({ revertedFiles: ['a.ts'], errors: ['conflict'] });
    await expect(recover(4, 'both')).rejects.toThrow('conflict');
    storage.prompt.mockResolvedValueOnce(undefined);
    await expect(recover(4, 'conversation')).rejects.toThrow('active branch');
    expect(storage.apply).not.toHaveBeenCalled();
    unmount();
  });
});
