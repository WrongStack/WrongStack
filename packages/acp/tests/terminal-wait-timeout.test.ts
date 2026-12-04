import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  ACPProtocolHandler,
  type RunTurn,
  type RunTurnResult,
} from '../src/agent/protocol-handler.js';
import type { AgentServerTransport } from '../src/agent/stdio-transport.js';

// Regression (round r2-acp-terminal-wait, 2026-12-03): `createRunTurnApi`'s
// `runTerminal` issued `terminal/wait_for_exit` without a deadline, so it took
// ACPProtocolHandler.request's hard-coded 60 s default. The client's
// TerminalServer keeps a command alive for its own `commandTimeoutMs`
// (5 minutes by default) and hosts budget 5 minutes per tool call, so any
// command finishing in (60 s, 300 s] was reported as
// `terminal/wait_for_exit timed out after 60000ms` and then released (killed)
// by `runTerminal`'s finally block. The wait now carries an explicit budget
// that outlasts the terminal runtime; a hung client is still bounded.

interface Msg {
  jsonrpc?: string;
  id?: string | number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string };
}

const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/**
 * In-memory ACP client: answers `terminal/*` through the transport, so the
 * real handler, `handleSessionPromptOp` and `createRunTurnApi` all run.
 * `wait_for_exit` is answered after `answerDelayMs` (61 s = a legitimate long
 * command; `null` = never, for the hung-client bound).
 */
function makeTerminalClient(answerDelayMs: number | null) {
  let counter = 0;
  const kinds = new Map<string, 'fast' | 'slow' | 'hung'>();
  const handle = (msg: Msg, receive: (reply: Msg) => void): void => {
    const id = msg.id;
    if (typeof msg.method !== 'string' || id === undefined) return;
    const params = (msg.params ?? {}) as Record<string, unknown>;
    const reply = (result: unknown): void => receive({ jsonrpc: '2.0', id, result });
    switch (msg.method) {
      case 'terminal/create': {
        const terminalId = `term_${++counter}`;
        const command = String(params.command);
        kinds.set(
          terminalId,
          command === 'hung-cmd' ? 'hung' : command === 'slow-cmd' ? 'slow' : 'fast',
        );
        reply({ terminalId });
        return;
      }
      case 'terminal/wait_for_exit': {
        const kind = kinds.get(String(params.terminalId));
        if (kind === 'hung' || answerDelayMs === null) return;
        if (kind === 'slow') {
          setTimeout(() => reply({ exitCode: 0 }), answerDelayMs);
        } else {
          reply({ exitCode: 0 });
        }
        return;
      }
      case 'terminal/output': {
        reply({ output: kinds.get(String(params.terminalId)) === 'slow' ? 'SLOW-OK' : 'FAST-OK' });
        return;
      }
      case 'terminal/release': {
        reply({});
        return;
      }
      default:
        reply({});
    }
  };
  return { handle };
}

async function makeSession(answerDelayMs: number | null) {
  const sent: Msg[] = [];
  let onMessage: ((m: Msg) => void) | undefined;
  const client = makeTerminalClient(answerDelayMs);
  const transport = {
    send: async (msg: Msg): Promise<void> => {
      sent.push(msg);
      client.handle(msg, (reply) => onMessage?.(reply));
    },
    onMessage: (fn: (m: Msg) => void): void => {
      onMessage = fn;
    },
  };
  const cwd = await mkdtemp(join(os.tmpdir(), 'acp-term-wait-'));
  dirs.push(cwd);
  let nextCommand = 'fast-cmd';
  let lastTerminal: { output: string; exitCode: number | null } | undefined;
  const runTurn: RunTurn = async (_input, _emit, api): Promise<RunTurnResult> => {
    if (!api) throw new Error('runTurn received no RunTurnApi');
    lastTerminal = await api.runTerminal({ command: nextCommand });
    return { stopReason: 'end_turn' };
  };
  const handler = new ACPProtocolHandler({
    transport: transport as never as AgentServerTransport,
    defaultCwd: cwd,
    runTurn,
  });
  await handler.handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: 1,
      clientCapabilities: { terminal: true, fs: { readTextFile: true, writeTextFile: true } },
    },
  } as never);
  await handler.handleMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'session/new',
    params: {},
  } as never);
  const sessionId = (sent.find((m) => m.id === 2)?.result as { sessionId?: string } | undefined)
    ?.sessionId;
  if (!sessionId) throw new Error('session/new returned no sessionId');

  return {
    lastTerminal: (): { output: string; exitCode: number | null } | undefined => lastTerminal,
    startPrompt: (id: number, command: string) => {
      nextCommand = command;
      lastTerminal = undefined;
      return handler.handleMessage({
        jsonrpc: '2.0',
        id,
        method: 'session/prompt',
        params: { sessionId, prompt: [{ type: 'text', text: `run ${command}` }] },
      } as never);
    },
    promptReply: (id: number): Msg | undefined => sent.find((m) => m.id === id),
  };
}

it('lets a legitimately long command resolve instead of timing out the wait at 60s', async () => {
  vi.useFakeTimers();
  const session = await makeSession(61_000);

  // Control — a fast command answers immediately and must keep working.
  const fastDone = session.startPrompt(3, 'fast-cmd');
  await vi.advanceTimersByTimeAsync(0);
  await fastDone;
  expect(session.promptReply(3)?.error).toBeUndefined();
  expect(session.lastTerminal()).toEqual({ output: 'FAST-OK', exitCode: 0 });

  // The regression — the client finishes this command after 61 s of its own
  // budget; the agent must still see the successful exit, not a timeout.
  const slowDone = session.startPrompt(4, 'slow-cmd');
  await vi.advanceTimersByTimeAsync(61_000);
  await slowDone;
  expect(session.promptReply(4)?.error).toBeUndefined();
  expect(session.promptReply(4)?.result).toMatchObject({ stopReason: 'end_turn' });
  expect(session.lastTerminal()).toEqual({ output: 'SLOW-OK', exitCode: 0 });
});

it('still bounds a client that never answers the wait', async () => {
  vi.useFakeTimers();
  const session = await makeSession(null);

  const done = session.startPrompt(5, 'hung-cmd');
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  await done;

  const reply = session.promptReply(5);
  expect(reply?.result).toBeUndefined();
  expect(reply?.error?.message).toMatch(/terminal\/wait_for_exit timed out after \d+ms/);
});
