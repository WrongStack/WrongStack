import { describe, expect, it } from 'vitest';
import { isMessageConfirmation, MESSAGE_RESEND_WINDOW_MS, MessageOutbox } from '../src/index.js';

const start = (eventEpoch: string) => ({
  type: 'session.start',
  payload: { sessionId: 's1', eventEpoch },
});
const message = (id: string, sentAt = 0) => ({
  id,
  sessionId: 's1',
  payload: { content: id },
  sentAt,
});
const ids = (list: { id: string }[]) => list.map((m) => m.id);

function connected() {
  const outbox = new MessageOutbox<{ content: string }>();
  outbox.receive(start('a'), 0);
  return outbox;
}

describe('MessageOutbox', () => {
  it('asks to send unanswered messages again, in order, until they are answered', () => {
    const outbox = connected();
    outbox.sent(message('m1'));
    outbox.sent(message('m2'));
    expect(ids(outbox.receive(start('a'), 1_000).resend)).toEqual(['m1', 'm2']);
    expect(ids(outbox.receive(start('a'), 2_000).resend)).toEqual(['m1', 'm2']);
    const ack = {
      type: 'key.operation_result',
      payload: { success: true, phase: 'user_message', requestId: 'm1', repeated: true },
    };
    expect(outbox.receive(ack, 2_100)).toMatchObject({ answered: { id: 'm1' }, repeated: true });
    expect(ids(outbox.receive(start('a'), 3_000).resend)).toEqual(['m2']);
  });

  it('gives messages back when another server process answers', () => {
    const outbox = connected();
    outbox.sent(message('m1'));
    expect(outbox.receive(start('b'), 1_000)).toMatchObject({
      resend: [],
      returned: [{ id: 'm1' }],
    });
    expect(outbox.isWaiting('m1')).toBe(false);
  });

  it('gives messages back once the resend window has passed', () => {
    const outbox = connected();
    outbox.sent(message('old', 0));
    outbox.sent(message('new', 1));
    const changes = outbox.receive(start('a'), MESSAGE_RESEND_WINDOW_MS + 1);
    expect(ids(changes.returned)).toEqual(['old']);
    expect(ids(changes.resend)).toEqual(['new']);
  });

  it('takes a refusal or a finished run as an answer, and nothing else', () => {
    const outbox = connected();
    for (const id of ['m1', 'm2', 'm3']) outbox.sent(message(id));
    outbox.receive({ type: 'error', payload: { requestId: 'm1' } });
    outbox.receive({ type: 'run.result', payload: { requestId: 'm2' } });
    outbox.receive({ type: 'key.operation_result', payload: { success: true, requestId: 'm3' } });
    outbox.receive({ type: 'error', payload: { message: 'unrelated' } });
    outbox.receive({ type: 'pong' });
    expect(['m1', 'm2', 'm3'].map((id) => outbox.isWaiting(id))).toEqual([false, false, true]);
  });

  it('waits for the 50 newest messages, and not for one it is told to forget', () => {
    const outbox = connected();
    for (let n = 1; n <= 51; n++) outbox.sent(message(`m${n}`));
    outbox.forget('m51');
    expect(['m1', 'm2', 'm50', 'm51'].map((id) => outbox.isWaiting(id))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('reports no answer for a message it does not know', () => {
    const reply = { type: 'error', payload: { requestId: 'elsewhere' } };
    expect(connected().receive(reply).answered).toBeNull();
  });

  it('knows a plain confirmation from other results', () => {
    const result = (payload: object) => ({ type: 'key.operation_result', payload });
    expect(isMessageConfirmation(result({ success: true, phase: 'user_message' }))).toBe(true);
    expect(isMessageConfirmation(result({ success: false, phase: 'user_message' }))).toBe(false);
    expect(isMessageConfirmation(result({ success: true }))).toBe(false);
    expect(isMessageConfirmation({ type: 'key.operation_result', payload: null })).toBe(false);
    expect(isMessageConfirmation({ type: 'error' })).toBe(false);
  });
});
