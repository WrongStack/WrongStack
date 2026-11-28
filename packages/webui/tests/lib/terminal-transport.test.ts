import type { Terminal } from '@xterm/xterm';
import { describe, expect, it, vi } from 'vitest';
import { bindTerminalTransport } from '../../src/lib/terminal-transport.js';
import type { WSSendOptions } from '../../src/lib/ws-client-contracts';
import type { WsStatus } from '../../src/lib/ws-client-utils';
import type { WSClientMessage, WSServerMessage } from '../../src/types';

type TerminalPort = Pick<Terminal, 'cols' | 'rows' | 'options' | 'write' | 'onData' | 'onResize'>;
type Create = Extract<WSClientMessage, { type: 'terminal.create' }>;

/** A recording socket: what the client sends, plus the server frames and status a test pushes. */
function makeSocket() {
  const handlers = new Map<string, Set<(message: WSServerMessage) => void>>();
  const sent: Array<{ message: WSClientMessage; options: WSSendOptions }> = [];
  let statusListener: ((status: WsStatus) => void) | null = null;
  return {
    sent,
    on(type: string, listener: (message: WSServerMessage) => void): () => void {
      const listeners = handlers.get(type) ?? new Set();
      handlers.set(type, listeners);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onStatus(listener: (status: WsStatus) => void): () => void {
      statusListener = listener;
      listener({ state: 'open' });
      return () => {
        statusListener = null;
      };
    },
    send(message: WSClientMessage, options: WSSendOptions): boolean {
      sent.push({ message, options });
      return true;
    },
    emit(type: string, message: WSServerMessage): void {
      for (const listener of handlers.get(type) ?? []) listener(message);
    },
    setStatus(state: 'open' | 'closed'): void {
      statusListener?.({ state });
    },
    listenerCount(): number {
      let count = 0;
      for (const listeners of handlers.values()) count += listeners.size;
      return count;
    },
  };
}

/** A recording xterm port: typed input and resizes reach the bound transport. */
function makeTerm() {
  const written: string[] = [];
  let dataListener: ((data: string) => void) | null = null;
  let resizeListener: ((size: { cols: number; rows: number }) => void) | null = null;
  const term: TerminalPort = {
    cols: 80,
    rows: 24,
    options: { disableStdin: true },
    write: (data) => {
      written.push(typeof data === 'string' ? data : new TextDecoder().decode(data));
    },
    onData: (listener) => {
      dataListener = listener;
      return {
        dispose: () => {
          dataListener = null;
        },
      };
    },
    onResize: (listener) => {
      resizeListener = listener;
      return {
        dispose: () => {
          resizeListener = null;
        },
      };
    },
  };
  return {
    term,
    written,
    type(data: string): void {
      dataListener?.(data);
    },
    resize(cols: number, rows: number): void {
      resizeListener?.({ cols, rows });
    },
  };
}

type Socket = ReturnType<typeof makeSocket>;

function bind(socket: Socket, terminal = makeTerm()) {
  const calls = {
    running: vi.fn(),
    onOutput: vi.fn(),
    exit: vi.fn(),
    replayGap: vi.fn(),
  };
  const stop = bindTerminalTransport({
    id: 't1',
    term: terminal.term,
    ws: socket,
    onRunning: calls.running,
    onOutput: calls.onOutput,
    onExit: calls.exit,
    onReplayGap: calls.replayGap,
  });
  return { ...calls, stop, terminal };
}

function ready(socket: Socket, resumed: boolean, lostOutput?: boolean): void {
  socket.emit('terminal.ready', {
    type: 'terminal.ready',
    payload: { id: 't1', resumed, ...(lostOutput === undefined ? {} : { lostOutput }) },
  });
}

function output(socket: Socket, sequence: number, data: string): void {
  socket.emit('terminal.output', {
    type: 'terminal.output',
    payload: { id: 't1', data, sequence },
  });
}

function inputsSent(socket: Socket): string[] {
  const data: string[] = [];
  for (const { message } of socket.sent) {
    if (message.type === 'terminal.input') data.push(message.payload.data);
  }
  return data;
}

function creates(socket: Socket): Create[] {
  const found: Create[] = [];
  for (const { message } of socket.sent) {
    if (message.type === 'terminal.create') found.push(message);
  }
  return found;
}

describe('terminal transport', () => {
  it('creates the terminal on the first open with a fresh resume key, never queueing', () => {
    const socket = makeSocket();
    bind(socket);
    expect(socket.sent).toHaveLength(1);
    const { message, options } = socket.sent[0]!;
    expect(message).toMatchObject({
      type: 'terminal.create',
      payload: {
        id: 't1',
        cols: 80,
        rows: 24,
        resumeOnly: false,
        after: 0,
        resumeKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      },
    });
    expect(options).toEqual({ queueIfDisconnected: false });
  });

  it('forwards typed input only once terminal.ready has enabled the terminal', () => {
    const socket = makeSocket();
    const { running, terminal } = bind(socket);
    terminal.type('a');
    expect(inputsSent(socket)).toEqual([]);
    expect(running).not.toHaveBeenCalled();
    ready(socket, false);
    expect(running).toHaveBeenCalledTimes(1);
    expect(terminal.term.options.disableStdin).toBe(false);
    terminal.type('b');
    expect(inputsSent(socket)).toEqual(['b']);
    expect(socket.sent.at(-1)?.options).toEqual({ queueIfDisconnected: false });
  });

  it('reconnects with resumeOnly and the last received sequence under the same resume key', () => {
    const socket = makeSocket();
    const { onOutput, terminal } = bind(socket);
    ready(socket, false);
    output(socket, 7, 'x');
    expect(terminal.written).toEqual(['x']);
    expect(onOutput).toHaveBeenCalledExactlyOnceWith('x');
    socket.setStatus('closed');
    expect(terminal.term.options.disableStdin).toBe(true);
    terminal.type('dropped');
    expect(inputsSent(socket)).toEqual([]);
    socket.setStatus('open');
    const [first, second] = creates(socket);
    expect(second).toMatchObject({
      type: 'terminal.create',
      payload: { id: 't1', cols: 80, rows: 24, resumeOnly: true, after: 7 },
    });
    expect(second?.payload.resumeKey).toBe(first?.payload.resumeKey);
  });

  it('does not write a replayed frame twice and reports a replay gap once', () => {
    const socket = makeSocket();
    const { onOutput, replayGap, terminal } = bind(socket);
    ready(socket, false);
    output(socket, 3, 'x');
    socket.setStatus('closed');
    socket.setStatus('open');
    ready(socket, true, true);
    expect(replayGap).toHaveBeenCalledTimes(1);
    // The server replays what it believes the client missed; sequence 3 is already on screen.
    output(socket, 3, 'x');
    output(socket, 4, 'y');
    expect(terminal.written).toEqual(['x', 'y']);
    expect(onOutput).toHaveBeenCalledTimes(2);
  });

  it('drops input typed while the socket is down and stops for good after exit', () => {
    const socket = makeSocket();
    const { exit, terminal } = bind(socket);
    ready(socket, false);
    socket.setStatus('closed');
    terminal.type('offline-keystroke');
    expect(inputsSent(socket)).toEqual([]);
    socket.setStatus('open');
    ready(socket, true);
    terminal.type('online');
    expect(inputsSent(socket)).toEqual(['online']);
    socket.emit('terminal.exit', { type: 'terminal.exit', payload: { id: 't1', exitCode: 0 } });
    expect(exit).toHaveBeenCalledExactlyOnceWith({ id: 't1', exitCode: 0 });
    expect(terminal.term.options.disableStdin).toBe(true);
    terminal.type('after-exit');
    expect(inputsSent(socket)).toEqual(['online']);
    socket.setStatus('open');
    expect(creates(socket)).toHaveLength(2);
  });

  it('closes the terminal and unsubscribes on dispose', () => {
    const socket = makeSocket();
    const { stop, terminal } = bind(socket);
    ready(socket, false);
    stop();
    expect(socket.sent.at(-1)?.message).toEqual({
      type: 'terminal.close',
      payload: { id: 't1' },
    });
    expect(socket.listenerCount()).toBe(0);
    output(socket, 1, 'late');
    expect(terminal.written).toEqual([]);
    terminal.type('ignored');
    expect(inputsSent(socket)).toEqual([]);
  });
});
