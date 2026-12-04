import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import {
  type ACPResponseSender,
  handleAcpTerminalRequest,
} from '../src/client/acp-session-callbacks.js';
import { TerminalServer } from '../src/client/terminal-server.js';
import type { ACPMessage } from '../src/types/acp-messages.js';

// Regression (round r1-acp-terminal-id, 2026-12-03): the terminal ownership
// guard was gated on `typeof params.terminalId === 'string'` while every
// handler looked the terminal up with `String(params.terminalId ?? '')`, so a
// non-string id that stringifies to a real one (`["term_1"]`) skipped the
// guard entirely and let one ACP session read / kill / release another
// session's terminal.

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

interface Reply {
  result?: unknown;
  error?: string;
}

async function terminalRequest(
  server: TerminalServer,
  id: number,
  method: string,
  params: Record<string, unknown>,
  ownerSessionId: string,
): Promise<Reply> {
  const reply: Reply = {};
  const sender: ACPResponseSender = {
    sendResult: async (_id, result) => {
      reply.result = result;
    },
    sendErrorResponse: async (_id, code, message) => {
      reply.error = `${code} ${message}`;
    },
  };
  // output / kill / release / wait_for_exit never consult the policy; a
  // terminal/create control in this suite does, and an approving host allows it.
  const senderPolicy = async () => ({ outcome: 'selected' as const, optionId: 'allow' });
  await handleAcpTerminalRequest(
    { jsonrpc: '2.0', id, method, params } as unknown as ACPMessage,
    server,
    senderPolicy,
    sender,
    { ownerSessionId },
  );
  return reply;
}

it('keeps terminal ids from other ACP sessions unreachable, whatever JSON type carries them', async () => {
  const dir = await mkdtemp(join(os.tmpdir(), 'acp-term-own-'));
  dirs.push(dir);
  const server = new TerminalServer({ projectRoot: dir, commandTimeoutMs: 15_000 });
  try {
    const { terminalId } = server.create({
      sessionId: 'child-a',
      command: process.execPath,
      args: ['-e', "console.log('CHILD-A-SECRET')"],
    });
    await server.waitForExit(terminalId);
    expect(server.output(terminalId).output).toContain('CHILD-A-SECRET');

    // The owner reads its own terminal.
    const own = await terminalRequest(
      server,
      1,
      'terminal/output',
      {
        sessionId: 'child-a',
        terminalId,
      },
      'child-a',
    );
    expect(own.error).toBeUndefined();
    expect(JSON.stringify(own.result)).toContain('CHILD-A-SECRET');

    // A foreign session naming the plain string id is refused.
    const foreignString = await terminalRequest(
      server,
      2,
      'terminal/output',
      {
        sessionId: 'child-b',
        terminalId,
      },
      'child-b',
    );
    expect(foreignString.result).toBeUndefined();
    expect(foreignString.error).toBe('-32602 Terminal is outside this ACP session.');

    // The regression: the same foreign read with the id wrapped in an array —
    // String(["term_N"]) === "term_N" — must be refused like the string form.
    const foreignArray = await terminalRequest(
      server,
      3,
      'terminal/output',
      {
        sessionId: 'child-b',
        terminalId: [terminalId],
      },
      'child-b',
    );
    expect(foreignArray.error).toBe('-32602 Terminal is outside this ACP session.');
    expect(JSON.stringify(foreignArray.result ?? '')).not.toContain('CHILD-A-SECRET');

    // The same guard covers kill (and release / wait_for_exit).
    const foreignKill = await terminalRequest(
      server,
      4,
      'terminal/kill',
      {
        sessionId: 'child-b',
        terminalId: [terminalId],
      },
      'child-b',
    );
    expect(foreignKill.error).toBe('-32602 Terminal is outside this ACP session.');

    // terminal/create carries no id yet and still works under an owner.
    const create = await terminalRequest(
      server,
      5,
      'terminal/create',
      {
        sessionId: 'child-b',
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
      },
      'child-b',
    );
    expect(create.error).toBeUndefined();
    expect((create.result as { terminalId?: string }).terminalId).toMatch(/^term_/);
    await server.waitForExit((create.result as { terminalId: string }).terminalId);
  } finally {
    server.dispose();
  }
});
