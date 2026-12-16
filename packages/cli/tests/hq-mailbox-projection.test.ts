import { expect, it } from 'vitest';
import { mapMailboxMessageToHqSummary } from '../../hq/src/mailbox-mapper.js';
import { buildProjectDetail } from '../src/hq-server/project-detail.js';
import { buildSnapshot } from '../src/hq-server/snapshot.js';
import type { ConnectedClient } from '../src/hq-server/types.js';

const timestamp = '2026-01-01T01:00:00.000Z';
const message = {
  id: 'm',
  from: 'a',
  to: 'b',
  subject: 's',
  body: 'text',
  readBy: {},
  completed: false,
  timestamp,
  type: 'note',
  priority: 'normal',
} as const;
function client(machineId: string, clientId: string, count: number, observedAt: string) {
  const snapshot = {
    mailboxId: 'box',
    scope: 'project',
    observedAt,
    agents: [],
    messages: [mapMailboxMessageToHqSummary(message)],
    totals: { messages: count, unread: count, incomplete: count, highPriority: 0, onlineAgents: 0 },
  };
  return {
    clientId,
    machineId,
    projectId: 'p',
    project: { projectId: 'p', machineId, projectName: 'Project' },
    connectedAt: timestamp,
    lastSeenAt: timestamp,
    kind: 'cli',
    capabilities: [],
    sessions: new Map(),
    fleets: new Map(),
    mcpSnapshots: new Map(),
    mailboxes: new Map([['box', snapshot]]),
    ws: {},
  } as unknown as ConnectedClient;
}

it('counts one current snapshot per machine, project and mailbox on both HTTP and WS', () => {
  const clients = new Map(
    [
      client('A', 'new', 2, '2026-01-02T00:00:00Z'),
      client('A', 'old', 9, timestamp),
      client('B', 'other', 3, timestamp),
    ].map((c) => [c.ws, c]),
  );
  const snapshot = buildSnapshot(clients);
  expect(snapshot.totals.unreadMailboxMessages).toBe(5);
  expect(snapshot.mailboxes).toHaveLength(2);
  expect(snapshot.mailboxes[0]?.lastActivityAt).toBe(timestamp);
  expect(buildProjectDetail(clients, 'p')?.mailboxes.map((m) => m.totals.messages)).toEqual([2, 3]);
});

it('chooses the highest mailbox revision even when clocks or publisher order disagree', () => {
  const current = client('A', 'current', 1, timestamp);
  const delayed = client('A', 'delayed', 8, '2026-02-01T00:00:00Z');
  const legacy = client('A', 'legacy', 9, '2026-03-01T00:00:00Z');
  for (const [c, revision] of [
    [current, 4],
    [delayed, 3],
  ] as const) {
    const page = c.mailboxes.get('box');
    if (page) c.mailboxes.set('box', { ...page, revision });
  }
  const clients = new Map([current, delayed, legacy].map((c) => [c.ws, c]));
  expect(buildSnapshot(clients).mailboxes).toMatchObject([
    { revision: 4, messageCount: 1, machineId: 'A' },
  ]);
  expect(buildProjectDetail(clients, 'p')?.mailboxes).toMatchObject([
    { revision: 4, machineId: 'A' },
  ]);
});

it('carries soft deletion and explicit restoration over the mailbox wire', () => {
  expect(mapMailboxMessageToHqSummary({ ...message, deletedAt: timestamp })).toMatchObject({
    deleted: true,
  });
  expect(mapMailboxMessageToHqSummary(message)).toMatchObject({ deleted: false });
});
