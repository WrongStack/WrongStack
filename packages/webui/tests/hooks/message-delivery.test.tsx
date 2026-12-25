/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Frame = { type: string; payload?: Record<string, unknown> };
class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSING = 2;
  static CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Frame[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 2;
  }
  messages() {
    return this.sent.filter((m) => m.type === 'user_message').map((m) => m.payload!);
  }
}
vi.stubGlobal('WebSocket', FakeSocket);
vi.stubGlobal(
  'fetch',
  vi.fn(async () => ({ ok: true, status: 200 })),
);

async function loadPage() {
  vi.resetModules();
  const { act, renderHook } = await import('@testing-library/react');
  const { useWebSocketBootstrap } = await import('../../src/hooks/useWebSocket');
  const { useConfigStore } = await import('../../src/stores');
  const lanes = await import('../../src/stores/chat-lanes');
  const { onTextReturned } = await import('../../src/lib/message-delivery');
  const { getWSClient } = await import('../../src/lib/ws-client');
  return {
    act,
    renderHook,
    useWebSocketBootstrap,
    useConfigStore,
    onTextReturned,
    getWSClient,
    ...lanes,
  };
}

describe('a WebUI message whose connection dies', () => {
  let page: Awaited<ReturnType<typeof loadPage>>;
  let unmount: () => void;
  let returned: [string, string, string[]][];
  const socket = () => FakeSocket.all[FakeSocket.all.length - 1]!;
  const settle = (ms: number) => page.act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const receive = (type: string, payload: Record<string, unknown>) =>
    page.act(() => socket().onmessage?.({ data: JSON.stringify({ type, payload }) }));
  const open = async (eventEpoch: string, capabilities = ['session.user-dedupe']) => {
    page.act(() => {
      socket().readyState = 1;
      socket().onopen?.();
    });
    receive('session.start', {
      sessionId: 's1',
      provider: 'p',
      model: 'm',
      cwd: '/x',
      eventEpoch,
      protocolVersion: 1,
      protocolCapabilities: capabilities,
    });
    await settle(0);
  };
  const write = (text: string) => {
    const id = page.getWSClient().sendMessage(text, undefined, false, 's1');
    page.chatLane('s1').addMessage({ id, role: 'user', content: text });
    page.chatLane('s1').setLoading(true);
    return id;
  };
  const bubble = (id: string) => page.chatLane('s1').messages.find((m) => m.id === id);
  const confirm = (requestId: string, extra = {}) =>
    receive('key.operation_result', {
      success: true,
      phase: 'user_message',
      message: 'ok',
      requestId,
      ...extra,
    });
  /** Nothing answers any more, and no close event comes: only the heartbeat notices. */
  const dieSilently = async () => {
    const dead = socket();
    for (let i = 0; i < 9 && socket() === dead; i += 1) await settle(10_000);
    expect(socket()).not.toBe(dead);
  };

  beforeEach(async () => {
    page = await loadPage();
    vi.useFakeTimers();
    FakeSocket.all.length = 0;
    returned = [];
    page.onTextReturned((sessionId, text, images) =>
      returned.push([sessionId, text, images.map((image) => image.dataUrl)]),
    );
    page.useConfigStore.setState({ autoConnect: true, wsUrl: 'ws://127.0.0.1:41000' } as never);
    page.ensureLane('s1');
    unmount = page.renderHook(() => page.useWebSocketBootstrap()).unmount;
    await settle(10);
  }, 30_000);
  afterEach(() => {
    unmount();
    vi.useRealTimers();
  });

  it('is sent again, once, with the same id', async () => {
    await open('a');
    const id = write('do it');
    expect(socket().messages()).toHaveLength(1);
    await settle(6_000);
    expect(bubble(id)?.status).toBe('unconfirmed');
    await dieSilently();
    await open('a');
    expect(socket().messages()).toEqual([
      expect.objectContaining({ requestId: id, content: 'do it', sessionId: 's1' }),
    ]);
    confirm(id, { repeated: true });
    expect(bubble(id)?.status).toBeUndefined();
    page.act(() => {
      socket().readyState = 3;
      socket().onclose?.({ code: 1006, reason: '' });
    });
    await settle(5_000);
    await open('a');
    expect(socket().messages()).toEqual([]);
    expect(returned).toEqual([]);
  });

  it('shows what another window of the chat wrote, and its own message once', async () => {
    await open('a');
    page.chatLane('s1').setMessages([]);
    const users = () => page.chatLane('s1').messages.filter((m) => m.role === 'user');
    // The composer adds its bubble without the id of the request.
    const own = page.getWSClient().sendMessage('mine', undefined, false, 's1');
    page.chatLane('s1').addMessage({ role: 'user', content: 'mine' });
    receive('session.user_message', { sessionId: 's1', id: own, content: 'mine' });
    confirm(own);
    expect(users().map((m) => m.content)).toEqual(['mine']);

    page.chatLane('s1').setLoading(false);
    const other = {
      sessionId: 's1',
      id: 'other-window',
      content: 'look',
      images: [{ data: 'AAAA', mediaType: 'image/png', name: 'shot.png' }],
    };
    receive('session.user_message', other);
    receive('session.user_message', other);
    expect(users().map((m) => m.content)).toEqual(['mine', 'look']);
    expect(users()[1]?.attachments).toMatchObject([
      { name: 'shot.png', dataUrl: 'data:image/png;base64,AAAA' },
    ]);
    expect(page.chatLane('s1').isLoading).toBe(true);
  });

  it.each(['with', 'without'])(
    'moves below the answer it had to wait for, %s the confirmation',
    async (confirmed) => {
      await open('a');
      page.chatLane('s1').setMessages([]);
      const id = page.getWSClient().sendMessage('next', undefined, false, 's1');
      page.chatLane('s1').addMessage({ role: 'user', content: 'next' });
      if (confirmed === 'with') {
        confirm(id, { queued: true });
        expect(page.chatLane('s1').messages).toEqual([]);
      }
      page.chatLane('s1').addMessage({ role: 'assistant', content: 'answer' });
      receive('queue.drained', {
        sessionId: 's1',
        item: { id: 'q1', text: 'next', addedAt: 1, requestId: id },
      });
      confirm(id, { queued: true });
      expect(page.chatLane('s1').messages.map((m) => m.content)).toEqual(['answer', 'next']);
      expect(returned).toEqual([]);
    },
  );

  it('goes back to the input when the server was restarted meanwhile', async () => {
    await open('a');
    const id = write('do it');
    await dieSilently();
    await open('b');
    expect(socket().messages()).toEqual([]);
    expect(returned).toEqual([['s1', 'do it', []]]);
    expect(bubble(id)?.status).toBe('failed');
    expect(page.chatLane('s1').isLoading).toBe(false);
  });

  it('is not followed against a server that cannot tell a repeat', async () => {
    await open('a', ['session.user-ack']);
    write('do it');
    expect(socket().messages()[0]).not.toHaveProperty('requestId');
    await dieSilently();
    await open('a', ['session.user-ack']);
    expect(socket().messages()).toEqual([]);
    expect(returned).toEqual([]);
  });

  it('is left alone once confirmed', async () => {
    await open('a');
    confirm(write('do it'));
    await dieSilently();
    await open('b');
    expect(socket().messages()).toEqual([]);
    expect(returned).toEqual([]);
  });

  it('is marked when the server refuses it', async () => {
    await open('a');
    const id = write('do it');
    receive('error', {
      sessionId: 's1',
      phase: 'user_message',
      message: 'Agent is already processing a request.',
      requestId: id,
    });
    expect(bubble(id)?.status).toBe('failed');
  });

  it('goes back with its images', async () => {
    await open('a');
    page
      .getWSClient()
      .sendMessage('look', [{ data: 'aGk=', mediaType: 'image/png', name: 'a.png' }], false, 's1');
    await dieSilently();
    await open('b');
    expect(returned).toEqual([['s1', 'look', ['data:image/png;base64,aGk=']]]);
  });

  describe('written while a run is going', () => {
    const CAPABILITIES = ['session.user-dedupe'];
    const notes = () => socket().sent.filter((m) => m.type === 'mailbox.send');
    const say = (text: string) => {
      page
        .getWSClient()
        .sendMailboxMessage({ type: 'btw', to: 'leader', subject: 'btw', body: text }, 's1');
      page.chatLane('s1').addMessage({ role: 'user', content: text });
    };

    it('is sent again with the same key and stays on screen', async () => {
      await open('a', CAPABILITIES);
      say('also this');
      const [first] = notes();
      expect(first?.payload?.idempotencyKey).toBe(first?.payload?.requestId);
      await settle(6_000);
      expect(page.chatLane('s1').messages.at(-1)?.status).toBe('unconfirmed');
      await dieSilently();
      await open('a', CAPABILITIES);
      expect(notes()).toEqual([first]);
      // The transcript that came with the reconnect does not have it.
      page.chatLane('s1').patch({ messages: [] });
      receive('mailbox.sent', { requestId: first?.payload?.requestId, success: true });
      expect(page.chatLane('s1').messages.map((m) => m.content)).toEqual(['also this']);
      expect(returned).toEqual([]);
    });

    it('goes back to the input when the server was restarted or refuses it', async () => {
      await open('a', CAPABILITIES);
      say('one');
      await dieSilently();
      await open('b', CAPABILITIES);
      expect(notes()).toEqual([]);
      say('two');
      receive('mailbox.sent', {
        requestId: notes()[0]?.payload?.requestId,
        success: false,
        error: 'No project root available',
      });
      expect(returned.map(([, text]) => text)).toEqual(['one', 'two']);
    });
  });

  describe('queued for later', () => {
    const QUEUE = ['session.prompt-queue', 'session.prompt-queue-dedupe'];
    const image = {
      id: 'i',
      dataUrl: 'data:image/png;base64,aGk=',
      mediaType: 'image/png',
      bytes: 2,
    };
    const added = () =>
      socket()
        .sent.filter((m) => m.type === 'queue.add')
        .map((m) => m.payload!);

    it('is sent again with the same id until the server lists it', async () => {
      await open('a', QUEUE);
      page.chatLane('s1').enqueue('next', 'queue');
      const [first] = added();
      expect(first?.requestId).toEqual(expect.any(String));
      await dieSilently();
      await open('a', QUEUE);
      expect(added()).toEqual([first]);
      receive('queue.state', { sessionId: 's1', items: [], requestId: first?.requestId });
      await dieSilently();
      await open('b', QUEUE);
      expect(added()).toEqual([]);
      expect(returned).toEqual([]);
    });

    it('goes back to the input with its images when the server was restarted', async () => {
      await open('a', QUEUE);
      page.chatLane('s1').enqueue('next', 'queue', [image]);
      await dieSilently();
      await open('b', QUEUE);
      expect(added()).toEqual([]);
      expect(returned).toEqual([['s1', 'next', [image.dataUrl]]]);
    });

    it('goes back to the input when the server refuses it', async () => {
      await open('a', QUEUE);
      page.chatLane('s1').enqueue('next', 'queue');
      receive('error', {
        sessionId: 's1',
        phase: 'queue.add',
        message: 'The queue is full.',
        requestId: added()[0]?.requestId,
      });
      expect(returned).toEqual([['s1', 'next', []]]);
    });

    it('is sent as before to a server that cannot tell a repeat', async () => {
      await open('a', ['session.prompt-queue']);
      page.chatLane('s1').enqueue('next', 'queue');
      expect(added()).toEqual([{ sessionId: 's1', text: 'next' }]);
      await dieSilently();
      await open('b', ['session.prompt-queue']);
      expect(returned).toEqual([]);
    });
  });
});
