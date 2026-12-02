/**
 * Mailbox traffic as topology wires — pure, no React.
 *
 * The hub→client wire used to carry the project-wide unread count on every client, so each
 * session looked equally addressed. Here each client gets the unread mail addressed to it, and
 * fresh mail between two agents on the map becomes a desk-to-desk route.
 */

import { isMailboxMessageUnread } from '@wrongstack/contracts/types/mailbox';
import type { MailboxMessage } from '../types';
import type { ResolvedClient } from './resolve.js';

/** How long a delivered message keeps its desk-to-desk route on the map. */
export const MAIL_ROUTE_FRESH_MS = 2 * 60_000;
/** At most this many routes, newest first, so a mail storm can't bury the graph. */
export const MAIL_ROUTE_LIMIT = 8;

export interface AgentMailRoute {
  id: string;
  source: string;
  target: string;
  subject: string;
  unread: boolean;
}

export interface MailEndpoint {
  clientId: string;
  sessionId?: string | undefined;
  officeId: string;
}

const BROADCAST = new Set(['*', 'all', '@all', 'everyone']);

function key(value: string | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

function sessionLeaf(sessionId: string | undefined): string {
  return sessionId?.split('/').filter(Boolean).pop() ?? '';
}

function endpointIndex(clients: ResolvedClient[]): Map<string, MailEndpoint[]> {
  const index = new Map<string, MailEndpoint[]>();
  for (const client of clients) {
    for (const agent of client.agents) {
      const endpoint: MailEndpoint = {
        clientId: client.id,
        sessionId: client.sessionId,
        officeId: agent.officeId,
      };
      const keys = new Set(
        [agent.serverId, agent.mailboxId, agent.name].map(key).filter((value) => value.length > 0),
      );
      for (const k of keys) {
        const list = index.get(k);
        if (list) list.push(endpoint);
        else index.set(k, [endpoint]);
      }
    }
  }
  return index;
}

/**
 * The one endpoint `name` means. Agent names repeat across sessions ("Leader" in every one),
 * so a session hint picks among several, then the other party's client; still ambiguous means
 * no answer rather than a guess.
 */
function resolveEndpoint(
  index: Map<string, MailEndpoint[]>,
  name: string,
  sessionHint: string | undefined,
  preferClient: string | undefined,
): MailEndpoint | undefined {
  const candidates = index.get(key(name));
  if (!candidates || candidates.length === 0) return undefined;
  if (candidates.length === 1) return candidates[0];
  const leaf = sessionLeaf(sessionHint);
  if (leaf) {
    const inSession = candidates.filter((c) => sessionLeaf(c.sessionId) === leaf);
    if (inSession.length === 1) return inSession[0];
  }
  if (preferClient) {
    const sameClient = candidates.filter((c) => c.clientId === preferClient);
    if (sameClient.length === 1) return sameClient[0];
  }
  return undefined;
}

/** Unread mail per client id: addressed to one of its agents, to its session, or to everyone. */
export function clientUnreadCounts(
  clients: ResolvedClient[],
  messages: MailboxMessage[],
): Map<string, number> {
  const counts = new Map<string, number>(clients.map((client) => [client.id, 0]));
  const index = endpointIndex(clients);
  const bump = (clientId: string) => counts.set(clientId, (counts.get(clientId) ?? 0) + 1);
  for (const message of messages) {
    if (!isMailboxMessageUnread(message)) continue;
    if (BROADCAST.has(key(message.to)) || message.scope === 'project') {
      for (const client of clients) bump(client.id);
      continue;
    }
    if (message.recipientSessionId) {
      const leaf = sessionLeaf(message.recipientSessionId);
      const client = clients.find((c) => sessionLeaf(c.sessionId) === leaf);
      if (client) {
        bump(client.id);
        continue;
      }
    }
    const sender = resolveEndpoint(index, message.from, message.senderSessionId, undefined);
    const recipient = resolveEndpoint(index, message.to, undefined, sender?.clientId);
    if (recipient) bump(recipient.clientId);
  }
  return counts;
}

/**
 * The desks a message travels between: its sender's desk, and the recipient's when that
 * desk is on the map too (broadcasts and off-map recipients have no target).
 */
export function mailEndpoints(
  clients: ResolvedClient[],
  message: MailboxMessage,
  index: Map<string, MailEndpoint[]> = endpointIndex(clients),
): { source: string; target?: string | undefined } | undefined {
  const sender = resolveEndpoint(index, message.from, message.senderSessionId, undefined);
  if (!sender) return undefined;
  if (BROADCAST.has(key(message.to))) return { source: sender.officeId };
  const recipient = resolveEndpoint(
    index,
    message.to,
    message.recipientSessionId ?? message.senderSessionId,
    sender.clientId,
  );
  if (recipient && recipient.officeId !== sender.officeId) {
    return { source: sender.officeId, target: recipient.officeId };
  }
  return { source: sender.officeId };
}

/** Fresh mail whose sender and recipient are both desks on the map, newest first. */
export function agentMailRoutes(
  clients: ResolvedClient[],
  messages: MailboxMessage[],
  now: number,
  freshnessMs = MAIL_ROUTE_FRESH_MS,
): AgentMailRoute[] {
  const index = endpointIndex(clients);
  const routes: AgentMailRoute[] = [];
  const seenPairs = new Set<string>();
  const sorted = [...messages].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  for (const message of sorted) {
    if (routes.length >= MAIL_ROUTE_LIMIT) break;
    const sentAt = Date.parse(message.timestamp);
    if (!Number.isFinite(sentAt) || now - sentAt > freshnessMs || sentAt - now > 60_000) continue;
    const ends = mailEndpoints(clients, message, index);
    if (!ends?.target) continue;
    // One wire per sender→recipient pair: the newest message labels it.
    const pair = `${ends.source}->${ends.target}`;
    if (seenPairs.has(pair)) continue;
    seenPairs.add(pair);
    routes.push({
      id: message.id,
      source: ends.source,
      target: ends.target,
      subject: message.subject,
      unread: isMailboxMessageUnread(message),
    });
  }
  return routes;
}
