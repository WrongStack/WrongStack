import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  externalSlashCommands,
  runAcpExternalSlashCommand,
  useAcpSlashCommands,
} from '../src/components/ChatInput/acp-slash-commands.js';
import { matchSlash } from '../src/components/ChatInput/slash-commands.js';
import { requestAcpCommands } from '../src/lib/acp-commands.js';
import { useAcpCommandsStore } from '../src/stores/acp-commands-store.js';

vi.mock('../src/lib/acp-commands.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requestAcpCommands: vi.fn(async () => [
    { name: 'review', description: 'Review the pending changes' },
  ]),
}));

// `/review` is deliberately NOT owned here: the agent's own `/review` must
// appear as an External suggestion (matchSlash separately guards it against
// the real SLASH_COMMANDS registry, which does own it).
const OWNED = [{ name: '/new' }, { name: '/compact', aliases: ['/squash'] }];

const AGENT_COMMANDS = [
  { name: 'review', description: 'The agent-native review' },
  { name: 'ctx', description: 'Context usage', inputHint: 'query' },
];

describe('externalSlashCommands', () => {
  it('labels the agents commands as External suggestions', () => {
    const suggestions = externalSlashCommands(OWNED, 'claude-code', AGENT_COMMANDS);
    expect(suggestions).toEqual([
      {
        name: '/review',
        description: 'Claude Code: The agent-native review',
        category: 'External',
      },
      { name: '/ctx', description: 'Claude Code: Context usage — query', category: 'External' },
    ]);
  });

  it('never offers a name the WebUI or engine already owns', () => {
    const suggestions = externalSlashCommands(OWNED, 'claude-code', [
      ...AGENT_COMMANDS,
      { name: 'compact', description: 'Agent compact' },
      { name: 'squash', description: 'Agent squash' },
    ]);
    // `/compact` collides by name and `/squash` by alias — both are dropped,
    // so one name can never dispatch two commands. The agent's `/review`
    // survives: this fixture's OWNED list does not own it.
    expect(suggestions.map((s) => s.name)).toEqual(['/review', '/ctx']);
  });
});

describe('matchSlash with external commands', () => {
  it('lists external suggestions last and keeps local names first', () => {
    const all = matchSlash('/c', externalSlashCommands(OWNED, 'claude-code', AGENT_COMMANDS));
    const names = all.map((c) => c.name);
    expect(names.indexOf('/compact')).toBeLessThan(names.indexOf('/ctx'));
    expect(names).toContain('/ctx');
  });

  it('filters colliding external names out of the picker', () => {
    const external = externalSlashCommands(OWNED, 'claude-code', [
      { name: 'compact', description: 'Agent compact' },
      ...AGENT_COMMANDS,
    ]);
    expect(matchSlash('/', external).some((c) => c.description.includes('Agent compact'))).toBe(
      false,
    );
    expect(matchSlash('/rev', external).map((c) => c.name)).toEqual(['/review']);
    expect(matchSlash('/ctx', external).map((c) => c.name)).toEqual(['/ctx']);
  });
});

describe('runAcpExternalSlashCommand', () => {
  beforeEach(() => {
    useAcpCommandsStore.setState({ bySession: {} });
    vi.mocked(requestAcpCommands).mockClear();
  });

  function client() {
    return {
      on: vi.fn(() => () => {}),
      send: vi.fn((_message: unknown) => true),
      withSession: <T extends Record<string, unknown>>(payload: T) => payload,
    };
  }

  it('dispatches an advertised command through the explicit /acp command form', () => {
    useAcpCommandsStore.getState().record('tab-1', 'claude-code', AGENT_COMMANDS);
    const ws = client();
    const sent = vi.fn();
    expect(
      runAcpExternalSlashCommand('/ctx', 'outline', 'tab-1', 'claude-code', ws, sent, sent),
    ).toBe(true);
    const frame = ws.send.mock.calls[0]?.[0] as { type: string; payload: Record<string, unknown> };
    expect(frame.type).toBe('command.run');
    expect(frame.payload).toMatchObject({
      name: 'acp',
      args: 'command ctx outline',
      sessionId: 'tab-1',
    });
  });

  it('ignores delayed command results after the composer switches target', () => {
    useAcpCommandsStore.getState().record('tab-1', 'claude-code', AGENT_COMMANDS);
    let reply: ((message: { payload: Record<string, unknown> }) => void) | undefined;
    const ws = {
      ...client(),
      on: vi.fn((_type: string, callback: (message: never) => void) => {
        reply = callback as unknown as typeof reply;
        return () => {};
      }),
    };
    const add = vi.fn();
    const sendPrompt = vi.fn();
    let active = true;
    expect(
      runAcpExternalSlashCommand(
        '/ctx',
        '',
        'tab-1',
        'claude-code',
        ws,
        add,
        sendPrompt,
        () => active,
      ),
    ).toBe(true);
    const frame = ws.send.mock.calls[0]?.[0] as { payload: Record<string, unknown> };
    active = false;
    expect(reply).toBeTypeOf('function');
    reply?.({
      payload: { requestId: frame.payload['requestId'], message: 'Forwarded', runText: '/ctx' },
    });
    expect(add).not.toHaveBeenCalled();
    expect(sendPrompt).not.toHaveBeenCalled();
  });

  it('lets an unadvertised name fall through instead of redirecting it', () => {
    useAcpCommandsStore.getState().record('tab-1', 'claude-code', AGENT_COMMANDS);
    const ws = client();
    expect(runAcpExternalSlashCommand('/unknown', '', 'tab-1', 'claude-code', ws, vi.fn())).toBe(
      false,
    );
    expect(ws.send).not.toHaveBeenCalled();
  });

  it('does not use a saved catalog after switching agents or returning to a non-ACP provider', () => {
    useAcpCommandsStore.getState().record('tab-1', 'claude-code', AGENT_COMMANDS);
    const ws = client();
    for (const agent of ['codex-cli', undefined]) {
      expect(runAcpExternalSlashCommand('/ctx', '', 'tab-1', agent, ws, vi.fn())).toBe(false);
    }
    expect(ws.send).not.toHaveBeenCalled();
  });

  it('never dispatches another session commands', () => {
    useAcpCommandsStore.getState().record('tab-1', 'claude-code', AGENT_COMMANDS);
    const ws = client();
    expect(runAcpExternalSlashCommand('/ctx', '', 'tab-2', 'claude-code', ws, vi.fn())).toBe(false);
    expect(ws.send).not.toHaveBeenCalled();
  });
});

describe('useAcpSlashCommands', () => {
  beforeEach(() => {
    useAcpCommandsStore.setState({ bySession: {} });
    vi.mocked(requestAcpCommands).mockClear();
    vi.mocked(requestAcpCommands).mockResolvedValue([{ name: 'review', description: 'r' }]);
  });

  it('returns only the current session suggestions and scopes requests to it', async () => {
    useAcpCommandsStore.getState().record('tab-1', 'claude-code', AGENT_COMMANDS);
    useAcpCommandsStore.getState().record('tab-2', 'codex-cli', [{ name: 'other' }]);
    const { result } = renderHook(() =>
      useAcpSlashCommands({ sessionId: 'tab-1', agentId: 'claude-code', owned: OWNED }),
    );
    expect(result.current.map((s) => s.name)).toEqual(['/review', '/ctx']);
    // Fresh catalog: no request. Switching agents re-keys the entry.
    const { result: otherAgent } = renderHook(() =>
      useAcpSlashCommands({ sessionId: 'tab-1', agentId: 'codex-cli', owned: OWNED }),
    );
    expect(otherAgent.current).toEqual([]);
    expect(requestAcpCommands).toHaveBeenCalledWith('codex-cli', 'tab-1');
  });

  it('refreshes a fresh but empty catalog when the first leader turn finishes', () => {
    useAcpCommandsStore.getState().record('tab-1', 'claude-code', []);
    const { rerender } = renderHook(
      ({ running }) =>
        useAcpSlashCommands({
          sessionId: 'tab-1',
          agentId: 'claude-code',
          owned: OWNED,
          running,
        }),
      { initialProps: { running: true } },
    );
    expect(requestAcpCommands).not.toHaveBeenCalled();
    rerender({ running: false });
    expect(requestAcpCommands).toHaveBeenCalledWith('claude-code', 'tab-1');
  });

  it('refreshes a stale catalog for the same session', async () => {
    useAcpCommandsStore.setState({
      bySession: {
        'tab-1': {
          agentId: 'claude-code',
          commands: AGENT_COMMANDS,
          at: Date.now() - 60_000,
        },
      },
    });
    renderHook(() =>
      useAcpSlashCommands({ sessionId: 'tab-1', agentId: 'claude-code', owned: OWNED }),
    );
    expect(requestAcpCommands).toHaveBeenCalledWith('claude-code', 'tab-1');
  });

  it('asks nothing for a plain-provider session', () => {
    renderHook(() => useAcpSlashCommands({ sessionId: 'tab-1', agentId: undefined, owned: OWNED }));
    expect(requestAcpCommands).not.toHaveBeenCalled();
  });
});
