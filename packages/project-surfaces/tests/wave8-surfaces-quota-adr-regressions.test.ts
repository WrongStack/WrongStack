import { describe, expect, it } from 'vitest';
import { adrCounts } from '../src/adr/adr-model.js';
import { eventFieldChanges } from '../src/kanban/task-activity-model.js';
import {
  formatQuotaResetIn,
  selectWorstQuotaWindow,
} from '../src/providers/provider-quota-store.js';

describe('Wave 8 project-surfaces regressions (F1101, F1102, F1104, F1105)', () => {
  it('F1101 & F1102: selectWorstQuotaWindow skips NaN windows and formatQuotaResetIn returns undefined on non-finite', () => {
    const worst = selectWorstQuotaWindow({
      k: {
        providerId: 'codex',
        meterId: 'm1',
        capturedAt: 1,
        windows: [
          { id: 'w1', usedPercent: Number.NaN },
          { id: 'w2', usedPercent: 95 },
        ],
      },
    } as never);
    expect(worst?.window.id).toBe('w2');
    expect(
      formatQuotaResetIn({ id: '5h', usedPercent: 50, resetsAt: Number.NaN } as never, 1000),
    ).toBeUndefined();
    expect(
      formatQuotaResetIn(
        { id: '5h', usedPercent: 50, resetsAt: Number.POSITIVE_INFINITY } as never,
        1000,
      ),
    ).toBeUndefined();
  });

  it('F1104 & F1105: adrCounts and eventFieldChanges guard Object.prototype keys', () => {
    const c1 = adrCounts([
      {
        id: '1',
        title: 'T',
        status: 'toString' as never,
        revision: 1,
        contentHash: 'h',
        updatedAt: '',
      },
    ] as never);
    expect(Object.hasOwn(c1, 'toString')).toBe(false);
    const c2 = adrCounts([
      { id: '1', title: 'T', status: 'all' as never, revision: 1, contentHash: 'h', updatedAt: '' },
    ] as never);
    expect(c2.all).toBe(1);

    const changes = eventFieldChanges({
      type: 'task.updated',
      before: { toString: 'v1' },
      after: {},
    } as never);
    expect(changes).toEqual([{ field: 'toString', before: 'v1', after: undefined }]);
  });
});
