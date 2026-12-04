import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ACPMessage } from '../src/types/acp-messages.js';

// Regression (round r3-acp-session-timeout, 2026-12-03): ACPSession handed
// host-supplied `timeoutMs` / `promptIdleTimeoutMs` (run-one-acp-task.ts,
// acp-subagent-runner.ts, CLI `subagent-timeout-ms`) straight to `setTimeout`.
// Both Node and Bun clamp a delay above 2^31-1 ms to 1 ms, so a host asking
// for a 34-day deadline instead killed every request in ~1 ms
// (`TimeoutOverflowWarning` + `initialize timed out after 3000000000ms`).
// terminal-server.ts / acp-session-callbacks.ts / handshake-timeout.ts already
// guard this hazard; the session deadlines now do the same.

interface FakeTransport {
  sent: ACPMessage[];
  respond: (id: number | string, result: unknown) => void;
}

const hoisted = vi.hoisted(() => ({ instances: [] as FakeTransport[] }));

vi.mock('../src/agent/stdio-transport.js', async () => {
  // Dynamic, not a static import: vi.mock is hoisted above the imports.
  const { FakeClientTransport } = await import('./helpers/fake-client-transport.js');
  class ClientTransport extends FakeClientTransport {
    constructor() {
      super();
      hoisted.instances.push(this as never as FakeTransport);
    }
    respond(id: number | string, result: unknown): void {
      this.emit({ jsonrpc: '2.0', id, result } as never as ACPMessage);
    }
  }
  return { ClientTransport, StdioTransport: class {} };
});

const { ACPSession: Session } = await import('../src/client/acp-session.js');

const PROJECT_ROOT = path.resolve(os.tmpdir(), `wstack-acp-host-timeout-${process.pid}`);
const INIT_RESULT = { protocolVersion: 1, agentCapabilities: {} };

function lastTransport(): FakeTransport {
  const t = hoisted.instances[hoisted.instances.length - 1];
  if (!t) throw new Error('no transport was constructed');
  return t;
}

function startSession(overrides: Partial<Parameters<typeof Session.start>[0]> = {}) {
  const pending = Session.start({ command: 'fake', projectRoot: PROJECT_ROOT, ...overrides });
  // Keep the rejection handled while the test arranges the peer's answer.
  pending.catch(() => undefined);
  return pending;
}

/** Answer `initialize` after a real silence longer than the runtime's 1 ms clamp. */
async function respondAfterSilence(transport: FakeTransport, delayMs: number): Promise<void> {
  await new Promise((r) => setImmediate(r));
  const init = transport.sent.find((m) => m.method === 'initialize');
  if (!init) throw new Error('initialize was never sent');
  await new Promise((r) => setTimeout(r, delayMs));
  transport.respond(init.id!, INIT_RESULT);
}

beforeEach(async () => {
  hoisted.instances.length = 0;
  await fsp.mkdir(PROJECT_ROOT, { recursive: true });
});

afterEach(async () => {
  hoisted.instances.length = 0;
  await fsp.rm(PROJECT_ROOT, { recursive: true, force: true });
});

it('does not turn a host deadline above 2^31-1 ms into a ~1 ms deadline', async () => {
  // Control — the same slow peer under the default deadline.
  const control = startSession();
  await respondAfterSilence(lastTransport(), 30);
  await expect(control).resolves.toBeInstanceOf(Session);

  // The regression — a 34-day deadline must behave like a long deadline, not
  // like the runtime's 1 ms substitute for an oversized timer.
  const slow = startSession({ timeoutMs: 3_000_000_000 });
  await respondAfterSilence(lastTransport(), 30);
  await expect(slow).resolves.toBeInstanceOf(Session);
});

it('does not stall a prompt whose host idle deadline exceeds 2^31-1 ms', async () => {
  const pending = startSession({ promptIdleTimeoutMs: 3_000_000_000 });
  const transport = lastTransport();
  await respondAfterSilence(transport, 0);
  const session = await pending;

  const prompt = session.prompt([{ type: 'text', text: 'hi' }], new AbortController().signal);
  prompt.catch(() => undefined);
  await vi.waitFor(() => {
    expect(transport.sent.some((m) => m.method === 'session/new')).toBe(true);
  });
  const newSession = transport.sent.find((m) => m.method === 'session/new');
  transport.respond(newSession!.id!, { sessionId: 'sess_1' });

  await vi.waitFor(() => {
    expect(transport.sent.some((m) => m.method === 'session/prompt')).toBe(true);
  });
  const promptRequest = transport.sent.find((m) => m.method === 'session/prompt');
  // The peer answers after a real silence longer than the runtime's 1 ms clamp.
  await new Promise((r) => setTimeout(r, 30));
  transport.respond(promptRequest!.id!, { stopReason: 'end_turn' });

  await expect(prompt).resolves.toMatchObject({ stopReason: 'end_turn' });
  await session.close({ graceMs: 1_000 });
});
