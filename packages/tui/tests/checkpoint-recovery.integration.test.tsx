import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Agent } from '@wrongstack/core/agent';
import { DefaultSessionRewinder, DefaultSessionStore } from '@wrongstack/core/storage';
import { render } from 'ink-testing-library';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { buildAgent, cleanupTestDirs } from '../../core/tests/core/agent-fixture.js';
import { MockProvider } from '../../core/tests/helpers/mock-provider.js';
import { CheckpointTimeline } from '../src/components/checkpoint-timeline.js';
import { type RestoreMode, useSessionRewind } from '../src/hooks/use-session-rewind.js';

it.each([
  ['w', 'files', 'first', 4],
  ['c', 'conversation', 'second', 2],
  ['b', 'both', 'first', 2],
] as const)('restores %s (%s) at the selected checkpoint', async (key, mode, text, count) => {
  const { agent, ctx, tmp } = await buildAgent(new MockProvider([]));
  const { session, state } = ctx;
  const sessionsDir = join(tmp, 'sessions');
  const file = join(tmp, 'example.txt');
  const reload = async () =>
    (await new DefaultSessionStore({ dir: sessionsDir }).load(session.id)).messages;
  const flush = async () => {
    await ctx.flushConversationJournal();
    await session.flush();
  };
  try {
    // The TUI package alias must resolve to the same Core source as the fixture.
    if (!(agent instanceof Agent)) throw new Error('Fixture and TUI loaded different Core builds');
    const journal = session.transcriptPath;
    if (!journal) throw new Error('Expected a file-backed session');
    await writeFile(file, 'first');
    for (const [index, prompt] of ['first', 'second'].entries()) {
      const content = [{ type: 'text' as const, text: prompt }];
      await session.append({ type: 'user_input', ts: new Date().toISOString(), content });
      state.appendMessage({ role: 'user', content });
      await ctx.flushConversationJournal();
      await session.writeCheckpoint(index, prompt);
      if (index === 1) {
        await writeFile(file, 'second');
        await session.writeFileSnapshot(index, [
          { path: file, action: 'modified', before: 'first', after: 'second' },
        ]);
      }
      state.appendMessage({ role: 'assistant', content: `${prompt} answer` });
      await flush();
    }
    const before = await readFile(journal);
    const history = await reload();
    const live = structuredClone(state.messages);
    expect(history).toHaveLength(4);
    expect(live).toHaveLength(4);
    const checkpoints = await new DefaultSessionRewinder(sessionsDir, tmp).listCheckpoints(
      session.id,
    );
    const generation = { current: 0 };
    const confirm = vi.fn<(index: number, scope: RestoreMode) => Promise<void>>();
    function Harness({ owner }: { owner: Agent }) {
      const [selected, select] = useState(0);
      const { handleRewindTo } = useSessionRewind({
        agent: owner,
        sessionsDir,
        liveDirector: () => null,
        sessionGenerationRef: generation,
      });
      confirm.mockImplementation(async (index, scope) => {
        const checkpoint = checkpoints[index];
        if (!checkpoint) throw new Error('No selected checkpoint');
        await handleRewindTo(checkpoint.promptIndex, scope);
      });
      return (
        <CheckpointTimeline
          checkpoints={checkpoints}
          selected={selected}
          onSelect={select}
          onConfirm={confirm}
          onClose={vi.fn()}
        />
      );
    }
    const view = render(<Harness owner={agent} />);
    const press = async (input: string, expected: string) => {
      view.stdin.write(input);
      await vi.waitFor(() => expect(view.lastFrame()).toContain(expected));
    };
    try {
      await press('\x1b[B', '▸ [1] second');
      await press('p', 'Preview only');
      await press('\x1b', 'Session Rewind');
      expect(confirm).not.toHaveBeenCalled();
      expect(generation.current).toBe(0);
      expect(await readFile(file, 'utf8')).toBe('second');
      expect(await readFile(journal)).toEqual(before);
      expect(await reload()).toEqual(history);
      expect(state.messages).toEqual(live);

      await press('\r', 'Preview only');
      await press(key, 'Enter confirm');
      view.stdin.write('\r');
      await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
      expect(confirm).toHaveBeenCalledWith(1, mode);
      await confirm.mock.results[0]?.value;
      await flush();
      expect(generation.current).toBe(1);
      expect(await readFile(file, 'utf8')).toBe(text);
      const expected = history.slice(0, count);
      expect(await reload()).toEqual(expected);
      if (mode === 'files') {
        expect(await readFile(journal)).toEqual(before);
        expect(state.messages).toEqual(live);
      } else {
        // Reload supplies timestamps; the live state also caches the token estimates.
        expect(state.messages).toEqual(
          expected.map((message, i) => ({ ...message, _estTokens: live[i]?._estTokens })),
        );
      }
    } finally {
      view.unmount();
    }
  } finally {
    await cleanupTestDirs([tmp]);
  }
});
