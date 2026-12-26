import { randomUUID } from 'node:crypto';
import type * as http from 'node:http';
import type { TrustBoundary } from '@wrongstack/core/security';
import type {
  HqCommand,
  HqCommandAuditEntry,
  HqCommandAuditLog,
  HqQueuedCommand,
} from '@wrongstack/hq';
import { tokenHasCapability, validateHqCommand } from '@wrongstack/hq';
import type { WebSocket } from 'ws';
import { authenticateBrowserRequest, hqAuthRequired, isCookieAuth, isTokenAuth } from '../auth.js';
import * as HqServerSnapshot from '../snapshot.js';
import { authorizeHqCommand } from '../trust-boundary.js';
import type { ConnectedClient, HqRouterMutableAuth, HqSessionEntry } from '../types.js';
import { readRequestBody, writeInvalidBody } from '../utils.js';
import { callerCanEnqueue } from './mailbox-handlers.js';

/** Commands that make the target machine execute something (`control.execute`). */
function isExecuteCommand(type: string): boolean {
  return type === 'run-command' || type === 'start-session';
}

export async function handleApiCommand(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  mutableAuth: HqRouterMutableAuth,
  sessions: Map<string, HqSessionEntry>,
  clients: Map<WebSocket, ConnectedClient>,
  browsers: Set<WebSocket>,
  auditLog: HqCommandAuditLog,
  trustBoundary: TrustBoundary,
): Promise<void> {
  const auth = authenticateBrowserRequest(req, url, mutableAuth, sessions);
  if (hqAuthRequired(mutableAuth) && !auth) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'unauthorized' }));
    return;
  }
  const canEnqueue = callerCanEnqueue(auth, mutableAuth);
  if (!canEnqueue) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'forbidden: token lacks control.enqueue capability' }));
    return;
  }

  let body: { clientId?: string; type?: string; payload?: unknown };
  try {
    const parsed: unknown = JSON.parse(await readRequestBody(req));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'expected a JSON object' }));
      return;
    }
    body = parsed as {
      clientId?: string;
      type?: string;
      payload?: unknown;
    };
  } catch (error) {
    writeInvalidBody(res, error);
    return;
  }
  if (typeof body.clientId !== 'string' || typeof body.type !== 'string') {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'missing clientId or type' }));
    return;
  }

  let target: ConnectedClient | undefined;
  for (const c of clients.values()) {
    if (c.clientId === body.clientId) {
      target = c;
      break;
    }
  }
  if (target === undefined) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'client not connected', clientId: body.clientId }));
    return;
  }
  if (!target.capabilities.includes('control.receive')) {
    res.writeHead(409, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'client does not accept control commands',
        clientId: body.clientId,
      }),
    );
    return;
  }

  const commandId = randomUUID();
  const queued: HqQueuedCommand = {
    commandId,
    type: body.type,
    createdAt: new Date().toISOString(),
    payload: body.payload ?? {},
    requiresAck: true,
    ...(isCookieAuth(auth)
      ? { authMethod: 'session' as const }
      : isTokenAuth(auth)
        ? { authMethod: 'bearer-token' as const }
        : {}),
  };
  const validated: HqCommand | null = validateHqCommand(queued);
  if (validated === null) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'unrecognized or malformed command', type: body.type }));
    return;
  }
  if (validated.type === 'acp-config' && !target.capabilities.includes('acp.config')) {
    res.writeHead(409, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'client does not support ACP model settings; restart with a current build',
      }),
    );
    return;
  }

  // Approving a tool call remotely is a stronger act than steering one:
  // `always` and `deny` write persistent policy, and `yes` can release a
  // destructive call. It gets its OWN capability rather than riding on
  // `control.enqueue`, so an operator can hand out a steer-only credential.
  if (
    (validated.type === 'approve' || validated.type === 'answer-input') &&
    (isCookieAuth(auth) || isTokenAuth(auth)) &&
    !credentialMayAnswer(auth.capabilities, validated)
  ) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: isCookieAuth(auth)
          ? 'forbidden: browser session lacks control.approve capability'
          : 'forbidden: token lacks control.approve capability',
      }),
    );
    return;
  }

  // The target has to advertise that it mirrors approvals. Without this an
  // `approve` queues against a client that will never answer it, and the
  // operator watches a command sit at "delivered" while the prompt on the
  // machine times out.
  if (
    (validated.type === 'approve' || validated.type === 'answer-input') &&
    !target.capabilities.includes('control.approve')
  ) {
    res.writeHead(409, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'client does not mirror approvals',
        clientId: body.clientId,
      }),
    );
    return;
  }

  // Starting a session launches a process on the target machine: it is
  // gated exactly like `run-command`, and the target must say it can do it.
  if (validated.type === 'start-session' && !target.capabilities.includes('session.start')) {
    res.writeHead(409, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'client cannot start sessions (needs --hq-allow-exec and a current release)',
        clientId: body.clientId,
      }),
    );
    return;
  }

  if (
    isExecuteCommand(validated.type) &&
    isCookieAuth(auth) &&
    auth.capabilities !== undefined &&
    !auth.capabilities.includes('control.execute')
  ) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'forbidden: browser session lacks control.execute capability',
      }),
    );
    return;
  }

  if (
    isExecuteCommand(validated.type) &&
    !tokenHasCapability(target.authToken, 'control.execute')
  ) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'forbidden: target client token lacks control.execute capability',
      }),
    );
    return;
  }

  const enqueuedBy = isCookieAuth(auth)
    ? (auth.tokenId ?? 'password-session')
    : isTokenAuth(auth)
      ? auth.id
      : 'open-mode';
  const authorization = await authorizeHqCommand({
    boundary: trustBoundary,
    command: validated,
    commandId,
    enqueuedBy,
    authMethod: isCookieAuth(auth) ? 'session' : 'bearer-token',
    target,
  });
  if (!authorization.allowed) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `command denied: ${authorization.reason}` }));
    return;
  }

  target.commandQueue.push(queued);
  const auditEntry: HqCommandAuditEntry = {
    commandId,
    type: validated.type,
    clientId: target.clientId,
    enqueuedBy,
    enqueuedAt: queued.createdAt,
    status: 'queued',
  };
  auditLog.record(auditEntry);
  HqServerSnapshot.broadcastCommandStatus(auditEntry, browsers);
  trimCommandQueue(target, browsers, auditLog);

  res.writeHead(202, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ commandId, queued: true, clientId: target.clientId }));
}

const MAX_QUEUED_COMMANDS_PER_CLIENT = 200;

/**
 * Cap the per-socket queue. The trimmed head is mostly delivered history (the
 * queue is the poll cursor's index, so entries stay after delivery), but a
 * client that stopped polling accumulates UNDELIVERED commands there too —
 * dropping those silently left their audit rows `queued` forever. Resolve
 * them as failed so the Control rail tells the operator the truth.
 */
function trimCommandQueue(
  target: ConnectedClient,
  browsers: Set<WebSocket>,
  auditLog: HqCommandAuditLog,
): void {
  const overflow = target.commandQueue.length - MAX_QUEUED_COMMANDS_PER_CLIENT;
  if (overflow <= 0) return;
  const dropped = target.commandQueue.splice(0, overflow);
  const droppedAt = new Date().toISOString();
  for (const command of dropped) {
    if (auditLog.get(command.commandId)?.status !== 'queued') continue;
    const updated = auditLog.updateForClient(command.commandId, target.clientId, {
      status: 'acked',
      ackStatus: 'failed',
      ackMessage: 'dropped from the queue: the client stopped polling for commands',
      ackedAt: droppedAt,
    });
    const entry = updated ? auditLog.get(command.commandId) : undefined;
    if (entry !== undefined) HqServerSnapshot.broadcastCommandStatus(entry, browsers);
  }
}

/** One-shot answers: they settle a single pending prompt and persist nothing. */
const ONE_SHOT_DECISIONS = new Set(['yes', 'no']);

/**
 * Whether a credential may answer a prompt.
 *
 * `control.approve` answers anything. `control.approve.once` — what the mobile
 * login carries — may release or refuse THIS call, or answer an ask_user
 * question, but never send `always`/`deny`, which write persistent policy onto
 * the machine: that is not a decision to hand to a phone's cookie. Before this
 * the mobile session had no answer rights at all while its Attention view
 * offered Allow/Deny buttons, so every tap came back 403.
 */
export function credentialMayAnswer(
  capabilities: readonly string[] | undefined,
  command: HqCommand,
): boolean {
  if (capabilities === undefined || capabilities.includes('control.approve')) return true;
  if (!capabilities.includes('control.approve.once')) return false;
  if (command.type === 'answer-input') return true;
  return command.type === 'approve' && ONE_SHOT_DECISIONS.has(command.decision);
}
