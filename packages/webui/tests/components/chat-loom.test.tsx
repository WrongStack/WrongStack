// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import type { LoomChat } from '@wrongstack/project-surfaces/loom/LoomChat';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatLoom } from '../../src/components/ChatView/ChatLoom';

// The shared surface is not this adapter's job: capture the props it receives.
const { loomChat } = vi.hoisted(() => ({ loomChat: vi.fn() }));
vi.mock('@wrongstack/project-surfaces/loom/LoomChat', () => ({
  LoomChat: (props: unknown) => {
    loomChat(props);
    return null;
  },
}));

const { client, config, session } = vi.hoisted(() => {
  const client = { send: vi.fn(), on: vi.fn((_type: string) => () => {}) };
  return {
    client,
    config: { wsUrl: 'ws://test', wsStatus: { state: 'open' } },
    session: { projectRoot: '/repo' },
  };
});
vi.mock('@/lib/ws-client', () => ({ getWSClient: () => client }));
vi.mock('@/stores', () => ({
  useConfigStore: (select: (s: unknown) => unknown) => select(config),
  useSessionStore: (select: (s: unknown) => unknown) => select(session),
}));

type Props = Parameters<typeof LoomChat>[0];

afterEach(() => {
  cleanup();
  loomChat.mockClear();
  client.send.mockClear();
  client.on.mockClear();
});

const lastProps = (): Props => loomChat.mock.calls.at(-1)?.[0] as Props;

describe('ChatLoom', () => {
  it('hands the conversation, its scope and the connection state to the shared surface', () => {
    render(<ChatLoom sessionId="2026-12-10/s1" />);
    const props = lastProps();
    expect(props.sessionId).toBe('2026-12-10/s1');
    expect(props.scopeKey).toBe(JSON.stringify(['ws://test', '/repo']));
    expect(props.connected).toBe(true);
  });

  it('forwards only the Loom chat frames, addressed to this conversation, without queueing off-line', () => {
    render(<ChatLoom sessionId="2026-12-10/s1" />);
    const { send } = lastProps();
    send('loom.chat.start', { sessionId: '2026-12-10/s1', token: 't1', ref: 'gated', inputs: {} });
    expect(client.send).toHaveBeenCalledWith(
      {
        type: 'loom.chat.start',
        payload: { sessionId: '2026-12-10/s1', token: 't1', ref: 'gated', inputs: {} },
      },
      { queueIfDisconnected: false },
    );
    client.send.mockClear();
    // Not a chat verb: nothing reaches the socket.
    send('loom.run.cancel', { runId: 'lr_1' });
    expect(client.send).not.toHaveBeenCalled();
  });

  it('subscribes to the Loom reply types and unsubscribes all of them', () => {
    render(<ChatLoom sessionId="2026-12-10/s1" />);
    const offs = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    let next = 0;
    client.on.mockImplementation(() => offs[next++]);
    const stop = lastProps().subscribe(() => {});
    expect(client.on.mock.calls.map(([type]) => type)).toEqual([
      'loom.chat.state',
      'loom.state',
      'loom.pipeline',
      'loom.error',
    ]);
    stop();
    for (const off of offs) expect(off).toHaveBeenCalledTimes(1);
  });
});
