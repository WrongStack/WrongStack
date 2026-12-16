import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMailboxChecker } from '../../core/src/core/mailbox-loop.js';
import { createMailboxSnapshotPayloadFromMailbox } from '../../hq/src/mailbox-mapper.js';
import { applySessionAffinityFilter } from '../src/mailbox-attach.js';
import {
  queryMessagesForActor,
  stripAggregateReceiptState,
} from '../src/mailbox-http-actor-query.js';
import { validateSend } from '../src/mailbox-http-validation.js';
import { SqliteMailbox } from '../src/sqlite-mailbox.js';

let dir: string;
let mb: SqliteMailbox;
const actorId = 'leader@aaa';
const actor = { actorId, sessionId: 'A', recipientAliases: new Set(['leader']) };
const input = {
  from: 'sender',
  to: 'leader',
  type: 'ask',
  subject: 'question',
  body: 'hello',
} as const;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mailbox-delivery-'));
  mb = new SqliteMailbox(dir);
});
afterEach(async () => {
  vi.useRealTimers();
  await mb.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('accepts a keyed send once across retries and owner restart; rejects changed content', async () => {
  const send = { ...input, idempotencyKey: 'task-7', ttlMs: 60000 };
  const [first, duplicate] = await Promise.all([mb.send(send), mb.send(send)]);
  expect(duplicate.id).toBe(first.id);
  await mb.close();
  mb = new SqliteMailbox(dir);
  expect(await mb.send({ ...send, priority: 'normal' })).toMatchObject({
    id: first.id,
    expiresAt: first.expiresAt,
  });
  await expect(mb.send({ ...send, body: 'different' })).rejects.toThrow(/idempotency/i);
  await expect(mb.send({ ...send, idempotencyKey: ' ' })).rejects.toThrow(/idempotency/i);
  expect((await mb.send({ ...send, from: 'other' })).id).not.toBe(first.id);
  expect((await mb.send(input)).id).not.toBe((await mb.send(input)).id);
  await mb.softDelete(first.id, actorId);
  expect((await mb.send(send)).id).toBe(first.id);
  expect(await mb.query({ ids: [first.id] })).toEqual([]);
});

it('reoffers read actionable mail after a dropped evaluation; only the evaluated actor is processed', async () => {
  const { id } = await mb.send(input);
  await mb.ack({ messageId: id, readerId: actorId, read: true });
  const check = poll();
  const commits: Array<() => Promise<void>> = [];
  const capture = (commit: () => Promise<void>) => commits.push(commit);
  expect(await check(capture)).toHaveLength(1);
  expect(await check(capture)).toHaveLength(1);
  expect(commits).toHaveLength(2);
  await commits[1]?.();
  expect(await check(capture)).toHaveLength(0);
  const receipt = async () => (await mb.query({ ids: [id], includeReceiptState: true }))[0];
  const after = await receipt();
  expect(after).toMatchObject({
    completed: false,
    recipientState: { [actorId]: { processedAt: expect.any(String) } },
  });
  await commits[0]?.();
  await mb.close();
  mb = new SqliteMailbox(dir);
  expect(await receipt()).toEqual(after);
  expect(await poll()(capture)).toHaveLength(0);
  expect(
    await mb.query({ to: 'leader', unreadBy: 'leader@bbb', pendingProcessing: true }),
  ).toHaveLength(1);
});

it('does not silently consume work after a failed processing write or when the session changes', async () => {
  const { id } = await mb.send({ ...input, sessionAffinity: { sessionId: 'A' } });
  const commits: Array<() => Promise<void>> = [];
  const check = poll();
  const capture = (commit: () => Promise<void>) => commits.push(commit);
  vi.spyOn(mb, 'recordProcessing').mockRejectedValueOnce(new Error('offline'));
  expect(await check(capture)).toHaveLength(1);
  expect(commits).toHaveLength(1);
  await expect(commits[0]?.()).rejects.toThrow('offline');
  expect(await check(capture)).toHaveLength(1);
  await expect(
    mb.recordProcessing({ actorId, sessionId: 'B', messageIds: [id] }),
  ).rejects.toThrow();
  await expect(
    mb.recordProcessing({ actorId: 'worker@aaa', sessionId: 'A', messageIds: [id] }),
  ).rejects.toThrow();
  expect((await mb.query({ ids: [id], includeReceiptState: true }))[0]).toMatchObject({
    recipientState: {},
    completed: false,
  });
});

it('rolls back mixed-recipient batches and never treats completion as processing', async () => {
  const valid = await mb.send(input);
  const other = await mb.send({ ...input, to: 'other' });
  await expect(
    mb.recordProcessing({ actorId, sessionId: 'A', messageIds: [valid.id, other.id] }),
  ).rejects.toThrow();
  expect(await mb.query({ ids: [valid.id], includeReceiptState: true })).toMatchObject([
    { recipientState: {} },
  ]);
  await mb.ack({ messageId: valid.id, readerId: actorId, completed: true });
  expect(await poll()(() => {})).toHaveLength(0);
  const [message] = await mb.query({ ids: [valid.id], includeReceiptState: true });
  expect(stripAggregateReceiptState(message!, actorId)).not.toHaveProperty('processedAt');
});

it('retains the HTTP send key and exposes processing only to the evaluated actor', async () => {
  const request = { ...input, from: 'external-bot', idempotencyKey: 'http-retry' };
  const { id } = await mb.send(validateSend(request));
  expect((await mb.send(validateSend(request))).id).toBe(id);
  await mb.recordProcessing({ actorId, sessionId: 'A', messageIds: [id] });
  const [message] = await mb.query({ ids: [id], includeReceiptState: true });
  expect(stripAggregateReceiptState(message!, actorId)).toMatchObject({
    processedAt: expect.any(String),
    readByMe: true,
    completedByMe: false,
  });
  expect(stripAggregateReceiptState(message!, 'leader@bbb')).not.toHaveProperty('processedAt');
});

it('excludes expired mail but still processes extended-year expiry dates', async () => {
  vi.useFakeTimers();
  await mb.send({ ...input, ttlMs: 1 });
  const { id } = await mb.send({ ...input, ttlMs: Number.MAX_SAFE_INTEGER });
  vi.advanceTimersByTime(2);
  const commits: Array<() => Promise<void>> = [];
  const check = poll();
  expect(await check((commit) => commits.push(commit))).toMatchObject([{ id }]);
  expect(commits).toHaveLength(1);
  await commits[0]?.();
  expect(await check((commit) => commits.push(commit))).toEqual([]);
});

function poll() {
  const check = createMailboxChecker({
    mailbox: mb,
    agentId: actorId,
    aliases: ['leader'],
    sessionId: 'A',
    ack: false,
    trackInjected: false,
    pendingProcessing: true,
  });
  return applySessionAffinityFilter(check, true, {
    getMailbox: () => mb,
    getSessionId: () => 'A',
    getAgentId: () => actorId,
    affinityCtx: {},
  });
}

it('delivers an eligible alias message behind a full page for another session', async () => {
  const mine = await mb.send({ ...input, sessionAffinity: { sessionId: 'A' } });
  for (let i = 0; i < 12; i++) await mb.send({ ...input, sessionAffinity: { sessionId: 'B' } });
  expect((await poll()()).map((m) => m.id)).toEqual([mine.id]);
});

it('applies actor session before limiting the shared inbox', async () => {
  const mine = await mb.send(input);
  await mb.send({ ...input, sessionAffinity: { sessionId: 'B' } });
  expect((await queryMessagesForActor(mb, actor, { limit: 1 })).map((m) => m.id)).toEqual([
    mine.id,
  ]);
});

it('retries failed receipts without injecting the assignment twice', async () => {
  const message = await mb.send(input);
  const ack = vi.spyOn(mb, 'ackMany').mockRejectedValueOnce(new Error('disconnected'));
  const check = poll();
  expect(await check()).toHaveLength(1);
  expect(await check()).toHaveLength(0);
  expect(ack).toHaveBeenCalledTimes(2);
  expect((await mb.query({ ids: [message.id] }))[0]?.readBy[actorId]).toBeDefined();
});

it('protects unfinished work from read cleanup and default TTL, but honors explicit expiry', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  await mb.registerAgent({ agentId: actorId, name: 'Leader', sessionId: 'A', pid: process.pid });
  const open = await mb.send({ ...input, type: 'assign', to: actorId });
  await mb.ack({ messageId: open.id, readerId: actorId, read: true });
  await mb.send({ ...input, ttlMs: 1 });
  vi.setSystemTime(Date.now() + 1000);
  await mb.autoCompact({ readMaxAgeMs: 100, defaultTtlMs: 500 });
  expect((await mb.query({})).map((m) => m.id)).toEqual([open.id]);
  await mb.autoCompact({ readMaxAgeMs: 100 });
  expect(await mb.query({})).toHaveLength(1);
  await mb.autoCompact({ incompleteMaxAgeMs: 500 });
  expect(await mb.query({})).toHaveLength(0);
});

it('persists owner ordering across replay, processing, deletion, restart and purge', async () => {
  const page = () => createMailboxSnapshotPayloadFromMailbox(mb, { mailboxId: 'project' });
  const initial = await page();
  expect(initial.revision).toBe(0);
  const keyed = { ...input, idempotencyKey: 'revision' };
  const { id } = await mb.send(keyed);
  const sent = await page();
  expect(sent.revision).toBeGreaterThan(0);
  await mb.send(keyed);
  expect((await page()).revision).toBe(sent.revision);
  await mb.recordProcessing({ actorId, sessionId: 'A', messageIds: [id] });
  const processed = await page();
  expect(processed.revision).toBeGreaterThan(sent.revision ?? 0);
  await mb.softDelete(id, actorId);
  const deleted = await page();
  expect(deleted.revision).toBeGreaterThan(processed.revision ?? 0);
  expect(deleted.totals.messages).toBe(0);
  expect(deleted.messages[0]?.deleted).toBe(true);
  await mb.close();
  mb = new SqliteMailbox(dir);
  expect((await page()).revision).toBe(deleted.revision);
  await mb.restore(id);
  const restored = await page();
  expect(restored.revision).toBeGreaterThan(deleted.revision ?? 0);
  await mb.clearAll();
  expect((await page()).revision).toBeGreaterThan(restored.revision ?? 0);
});

it('retries a torn HQ page if a mutation commits between page and totals', async () => {
  const { id } = await mb.send(input);
  const query = mb.query.bind(mb);
  vi.spyOn(mb, 'query').mockImplementationOnce(async (opts) => {
    const result = await query(opts);
    await mb.softDelete(id, actorId);
    return result;
  });
  const snapshot = await createMailboxSnapshotPayloadFromMailbox(mb, { mailboxId: 'box' });
  expect(snapshot.messages).toMatchObject([{ mailId: id, deleted: true }]);
  expect(snapshot.totals.messages).toBe(0);
  expect(snapshot.revision).toBe(mb.messageRevision());
});

it('HQ counts retained messages beyond the page, excluding soft deletions', async () => {
  const first = await mb.send({ ...input, priority: 'high' });
  await mb.ack({ messageId: first.id, readerId: actorId, read: true });
  for (let i = 0; i < 50; i++) await mb.send(input);
  const removed = await mb.send(input);
  await mb.softDelete(removed.id, actorId);
  const snapshot = await createMailboxSnapshotPayloadFromMailbox(mb, { mailboxId: 'project' });
  expect(snapshot.messages).toHaveLength(50);
  expect(snapshot.totals).toMatchObject({
    messages: 51,
    unread: 50,
    incomplete: 51,
    highPriority: 1,
  });
});
