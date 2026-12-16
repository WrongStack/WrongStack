import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  MailboxMessage,
  MailboxMessageProjection,
  MailboxProcessingInput,
  MailboxSendInput,
} from '@wrongstack/contracts/types/mailbox';
import { normalizeMailboxMessageType } from './mailbox-message-codec.js';
import {
  isMailboxMessageVisibleTo,
  mailboxIdentityBase,
  normalizeRecipient,
  validateSendType,
} from './mailbox-predicates.js';
import { MAILBOX_TYPE_PROPERTIES } from './mailbox-type-properties.js';
import { persistMessage } from './sqlite-mailbox-rows.js';

// Date#toISOString rejects values beyond the ECMAScript date range.
const MAX_EXPIRES_AT_MS = 8_640_000_000_000_000;

/** Called inside the owner's write transaction. Replay does not mutate or publish. */
export function acceptSend(
  db: DatabaseSync,
  input: MailboxSendInput,
  allowRuntimeControl: boolean,
) {
  const type = normalizeMailboxMessageType(input.type);
  const to = normalizeRecipient(input.to, input.senderSessionId);
  if (!(allowRuntimeControl && type === 'control')) validateSendType(type, to);
  const timestamp = new Date().toISOString();
  const message: MailboxMessage = {
    id: randomUUID(),
    from: input.from,
    to,
    type,
    ...(input.audience !== undefined && input.audience !== 'all'
      ? { audience: input.audience }
      : {}),
    subject: input.subject,
    body: input.body,
    priority: input.priority ?? 'normal',
    readBy: {},
    completed: false,
    timestamp,
    ...(input.replyTo !== undefined ? { replyTo: input.replyTo } : {}),
    ...(input.taskContext !== undefined ? { taskContext: input.taskContext } : {}),
    ...(input.senderSessionId !== undefined ? { senderSessionId: input.senderSessionId } : {}),
    ...(input.sessionAffinity !== undefined ? { sessionAffinity: input.sessionAffinity } : {}),
    ...(input.ttlMs !== undefined
      ? {
          expiresAt: new Date(Math.min(Date.now() + input.ttlMs, MAX_EXPIRES_AT_MS)).toISOString(),
        }
      : {}),
  };

  const key = input.idempotencyKey;
  if (key === undefined) {
    persistMessage(db, message);
    return { message, replay: false };
  }
  if (
    typeof key !== 'string' ||
    key.length > 128 ||
    !key.trim() ||
    key.trim() !== key ||
    key.includes('\0')
  )
    throw Object.assign(new TypeError('Invalid mailbox idempotency key'), {
      name: 'InvalidMailboxIdempotencyKey',
    });
  // Hash normalized delivery semantics, never owner-generated ids, times or receipts.
  const canonical = JSON.stringify(
    { ...message, id: undefined, timestamp: undefined, expiresAt: undefined, ttlMs: input.ttlMs },
    (_field, value: unknown) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      return Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    },
  );
  const fingerprint = createHash('sha256').update(canonical).digest('hex');
  const previous = db
    .prepare(
      'SELECT k.fingerprint, m.data FROM mailbox_send_keys k JOIN messages m ON m.id=k.message_id WHERE k.sender=? AND k.key=?',
    )
    .get(input.from, key);
  if (previous) {
    if (previous.fingerprint !== fingerprint)
      throw Object.assign(new Error('Mailbox idempotency key conflict'), {
        name: 'MailboxIdempotencyConflict',
      });
    if (typeof previous.data !== 'string') throw new Error('Missing mailbox replay data');
    return { message: JSON.parse(previous.data) as MailboxMessage, replay: true };
  }
  persistMessage(db, message);
  db.prepare(
    'INSERT INTO mailbox_send_keys(sender,key,fingerprint,message_id) VALUES(?,?,?,?)',
  ).run(input.from, key, fingerprint, message.id);
  return { message, replay: false };
}

/** Owner-only operation; never inferred from read, acknowledgement or outcome. */
export function commitProcessing(
  db: DatabaseSync,
  input: MailboxProcessingInput,
  find: (id: string) => MailboxMessageProjection | undefined,
  timestamp: string,
) {
  const { actorId, sessionId, messageIds } = input;
  if (
    typeof actorId !== 'string' ||
    !actorId.trim() ||
    typeof sessionId !== 'string' ||
    !sessionId.trim() ||
    !Array.isArray(messageIds) ||
    messageIds.length > 500
  )
    throw new TypeError('Invalid mailbox processing batch');
  const agent = db.prepare('SELECT session_id,role FROM agents WHERE agent_id=?').get(actorId);
  if (agent && agent.session_id !== sessionId)
    throw new Error('Mailbox processing session changed');
  const role = typeof agent?.role === 'string' ? agent.role : undefined;
  const targets = new Set([actorId, mailboxIdentityBase(actorId), '@session:' + sessionId, '*']);
  const changed: MailboxMessage[] = [];
  for (const id of new Set(messageIds)) {
    if (typeof id !== 'string' || !id) throw new TypeError('Invalid mailbox processing message');
    const m = find(id);
    if (!m || m.deletedAt || (m.expiresAt && Date.parse(m.expiresAt) <= Date.parse(timestamp)))
      continue;
    if (
      !MAILBOX_TYPE_PROPERTIES[m.type]?.requiresAction ||
      !targets.has(m.to) ||
      !isMailboxMessageVisibleTo(m, actorId, role) ||
      (m.sessionAffinity?.sessionId && m.sessionAffinity.sessionId !== sessionId)
    )
      throw new Error('Mailbox processing recipient mismatch');
    if (m.recipientState[actorId]?.processedAt) continue;
    db.prepare(
      'INSERT INTO message_receipts(message_id,actor_id,read_at) VALUES(?,?,?) ON CONFLICT(message_id,actor_id) DO UPDATE SET read_at=COALESCE(read_at,excluded.read_at)',
    ).run(id, actorId, m.readBy[actorId] ?? timestamp);
    db.prepare(
      'INSERT INTO mailbox_processing(message_id,actor_id,processed_at) VALUES(?,?,?)',
    ).run(id, actorId, timestamp);
    changed.push(m);
  }
  return changed;
}
