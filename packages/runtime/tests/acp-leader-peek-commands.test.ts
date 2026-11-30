import { expect, it } from 'vitest';
import { untrackAcpLeader } from '../src/acp-leader/acp-leader-host.js';
import { AcpLeaderProvider } from '../src/acp-leader/acp-leader-provider.js';

/**
 * `peekNativeCommands` is the autocomplete read: it must answer from a
 * session the provider ALREADY leads and never start the agent's subprocess.
 * A missing session (no leader turn yet) is an empty list, not a spawn.
 */
it('peeks the live commands of a session it already leads without spawning', async () => {
  const provider = new AcpLeaderProvider({
    bootConfig: { model: 'claude-code' } as never,
    buildProvider: () => undefined,
  });
  const stub = {
    agentId: 'claude-code',
    session: {
      getAvailableCommands: () => [
        { name: 'review', description: 'Review the changes', input: { hint: 'focus' } },
        { name: 'compact', description: 'Compact history' },
      ],
    },
  };
  (provider as unknown as { sessions: Map<string, Promise<unknown>> }).sessions.set(
    'tab-1',
    Promise.resolve(stub),
  );
  try {
    expect(await provider.peekNativeCommands('claude-code', 'tab-1')).toEqual([
      { name: 'review', description: 'Review the changes', inputHint: 'focus' },
      { name: 'compact', description: 'Compact history' },
    ]);
  } finally {
    untrackAcpLeader(provider);
  }
});

it('answers an unknown session, another agent, or a closed provider with an empty list', async () => {
  const provider = new AcpLeaderProvider({
    bootConfig: { model: 'claude-code' } as never,
    buildProvider: () => undefined,
  });
  const stub = { agentId: 'claude-code', session: { getAvailableCommands: () => [] } };
  (provider as unknown as { sessions: Map<string, Promise<unknown>> }).sessions.set(
    'tab-1',
    Promise.resolve(stub),
  );
  try {
    // No leader session for that conversation yet: empty, and `loadAcp`
    // never ran, so nothing was imported or spawned for the peek.
    expect(await provider.peekNativeCommands('claude-code', 'tab-other')).toEqual([]);
    expect((provider as unknown as { acp?: unknown }).acp).toBeUndefined();
    // The session leads a different agent than the one asked about.
    expect(await provider.peekNativeCommands('codex-cli', 'tab-1')).toEqual([]);
    (provider as unknown as { closed: boolean }).closed = true;
    expect(await provider.peekNativeCommands('claude-code', 'tab-1')).toEqual([]);
  } finally {
    untrackAcpLeader(provider);
  }
});
