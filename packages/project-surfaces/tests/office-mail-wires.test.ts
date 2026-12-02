import { describe, expect, it } from 'vitest';
import {
  agentMailRoutes,
  clientUnreadCounts,
  MAIL_ROUTE_FRESH_MS,
} from '../src/office/OfficeMapCanvas/mail-wires.js';
import type { ResolvedAgent, ResolvedClient } from '../src/office/OfficeMapCanvas/resolve.js';
import type { MailboxMessage } from '../src/office/types';

const NOW = Date.UTC(2026, 11, 2, 12, 0, 0);

function agent(clientId: string, serverId: string, name: string): ResolvedAgent {
  return {
    officeId: `${clientId}__agent-${serverId}`,
    serverId,
    name,
    status: 'active',
    iteration: 0,
    toolCalls: 0,
    costUsd: 0,
    tokensIn: 0,
    tokensOut: 0,
    presenceSource: 'registry',
  };
}

const clients: ResolvedClient[] = [
  {
    id: 'client-s1',
    type: 'tui',
    label: 'TUI',
    sublabel: '',
    status: 'active',
    sessionId: 's1',
    agents: [agent('client-s1', 'leader', 'Leader'), agent('client-s1', 'ada', 'Ada')],
  },
  {
    id: 'client-s2',
    type: 'webui',
    label: 'WebUI',
    sublabel: '',
    status: 'active',
    sessionId: 's2',
    agents: [agent('client-s2', 'leader', 'Leader'), agent('client-s2', 'knuth', 'Knuth')],
  },
];

function mail(
  id: string,
  from: string,
  to: string,
  extra: Partial<MailboxMessage> = {},
): MailboxMessage {
  return {
    id,
    from,
    to,
    type: 'status',
    subject: `about ${id}`,
    body: '',
    priority: 'normal',
    readBy: {},
    readByCount: 0,
    completed: false,
    timestamp: new Date(NOW - 5_000).toISOString(),
    ...extra,
  };
}

describe('office topology mail wires', () => {
  it('counts unread mail per addressed client instead of repeating the project total', () => {
    const counts = clientUnreadCounts(clients, [
      mail('a', 'Ada', 'Knuth'),
      mail('b', 'Knuth', 'Leader', { senderSessionId: 's2' }),
      mail('c', 'Ada', 'Leader', { recipientSessionId: 's1' }),
      mail('d', 'Ada', 'Knuth', { readByCount: 1 }),
      mail('e', 'Leader', '*', { senderSessionId: 's1' }),
    ]);
    // a → Knuth (s2); b → s2's leader (same client as its sender); c → s1; e → everyone.
    expect(counts.get('client-s1')).toBe(2);
    expect(counts.get('client-s2')).toBe(3);
  });

  it('draws one desk-to-desk route per pair for fresh mail only', () => {
    const routes = agentMailRoutes(
      clients,
      [
        mail('new', 'Ada', 'Knuth', { timestamp: new Date(NOW - 1_000).toISOString() }),
        mail('older', 'Ada', 'Knuth', {
          timestamp: new Date(NOW - 2_000).toISOString(),
          readByCount: 1,
        }),
        mail('stale', 'Knuth', 'Ada', {
          timestamp: new Date(NOW - MAIL_ROUTE_FRESH_MS - 1).toISOString(),
        }),
        mail('ambiguous', 'Knuth', 'Leader'),
        mail('self', 'Ada', 'Ada'),
        mail('broadcast', 'Ada', '*'),
      ],
      NOW,
    );
    expect(routes.map((route) => route.id)).toEqual(['new', 'ambiguous']);
    expect(routes[0]).toMatchObject({
      source: 'client-s1__agent-ada',
      target: 'client-s2__agent-knuth',
      subject: 'about new',
      unread: true,
    });
    // Knuth's own session hosts the only reachable "Leader" for him.
    expect(routes[1]?.target).toBe('client-s2__agent-leader');
  });
});
