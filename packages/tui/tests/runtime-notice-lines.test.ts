import { delegationDeliveryId, LeaderDeliveryHub } from '@wrongstack/coordination';
import { describe, expect, it, vi } from 'vitest';
import { attachRuntimeNoticeLines } from '../src/hooks/runtime-notice-lines.js';

/** The TUI prints each runtime notice of its own session as a history line. */

function notice(sessionId: string, seq: number, body?: string) {
  return {
    deliveryId: `notice:watch:pw-3#${seq}`,
    sessionId,
    kind: 'runtime_notice' as const,
    createdAt: Date.now(),
    wake: true,
    payload: {
      source: 'watch' as const,
      handle: 'pw-3',
      title: 'process_watch pw-3 (dev server): 5 new lines.',
      ...(body ? { body } : {}),
    },
  };
}

describe('runtime notice lines', () => {
  it('prints this session’s notices with a few output lines, and nothing else', () => {
    const hub = new LeaderDeliveryHub();
    const dispatch = vi.fn();
    const off = attachRuntimeNoticeLines(hub, () => 'tui-session', dispatch);
    hub.enqueue(notice('other-session', 1, 'x'));
    hub.enqueue({
      deliveryId: delegationDeliveryId('d1'),
      sessionId: 'tui-session',
      kind: 'delegation_result',
      createdAt: Date.now(),
      wake: true,
      payload: { delegationId: 'd1', target: 'h', task: 't', ok: true, handoffs: 0, summary: 's' },
    });
    expect(dispatch).not.toHaveBeenCalled();

    hub.enqueue(notice('tui-session', 2, 'a\nb\n\nc\nd\ne'));
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch.mock.calls[0]?.[0]).toEqual({
      type: 'addEntry',
      entry: {
        kind: 'info',
        text: '◉ watch pw-3 · process_watch pw-3 (dev server): 5 new lines.\n    a\n    b\n    c\n    … 2 more lines',
      },
    });

    off();
    hub.enqueue(notice('tui-session', 3));
    expect(dispatch).toHaveBeenCalledOnce();
  });
});
