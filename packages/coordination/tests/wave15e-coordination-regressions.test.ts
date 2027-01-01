import { describe, expect, it } from 'vitest';
import { parseSinceMs } from '../src/mailbox-http-validation.js';
import { applyAckToMessage } from '../src/mailbox-receipt-folding.js';
import { resolveMailboxRetentionState } from '../src/mailbox-retention-state.js';
import { phaseForRole } from '../src/model-matrix.js';

describe('Wave 15E coordination regressions (F1284-F1287)', () => {
  it('F1284: resolveMailboxRetentionState treats #-qualified recipients as direct recipients', () => {
    const res = resolveMailboxRetentionState(
      {
        id: 'm1',
        to: 'worker#1234',
        from: 'leader',
        timestamp: '2026-01-01T00:00:00.000Z',
        recipientState: {
          'worker#1234': { actorId: 'worker#1234', completedAt: '2026-01-01T00:00:00.000Z' },
        },
      } as never,
      undefined,
    );
    expect(res.completed).toBe(true);
  });

  it('F1285: applyAckToMessage preserves actorId for prototype-key readerId', () => {
    const res = applyAckToMessage(
      {
        id: 'm1',
        to: 'all',
        from: 'leader',
        timestamp: '2026-01-01T00:00:00.000Z',
        readBy: {},
        recipientState: {},
      } as never,
      { messageId: 'm1', readerId: 'toString', read: true } as never,
      '2026-01-01T00:00:00.000Z',
    );
    expect(res.state.actorId).toBe('toString');
  });

  it('F1286: phaseForRole returns undefined for prototype keys', () => {
    expect(phaseForRole('toString')).toBeUndefined();
    expect(phaseForRole('constructor')).toBeUndefined();
  });

  it('F1287: parseSinceMs clamps oversized defaultMaxAgeMs instead of throwing RangeError', () => {
    const res = parseSinceMs('/mailbox/query', Number.MAX_SAFE_INTEGER);
    expect('minTimestampIso' in res).toBe(true);
  });
});
