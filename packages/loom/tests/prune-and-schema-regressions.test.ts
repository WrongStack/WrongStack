import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunStore } from '../src/journal/run-store.js';
import { validateJsonSchema } from '../src/schema/json-schema.js';

describe('loom RunStore.prune and validateJsonSchema regressions', () => {
  it('never deletes planned runs when before or keep is non-finite', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'loom-f914-'));
    try {
      const store = new RunStore(base);
      const runId = 'lr_20260101000000_aaaaaa';
      await store.create({
        runId,
        pipelineId: 'p1',
        pipelineRef: null,
        revision: 'r1',
        pipelineText: '',
        tier: 'project',
        projectRoot: base,
        trigger: { kind: 'manual' },
        status: 'success',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        inputs: {},
      });

      const res = await store.prune({ before: Number.NaN, keep: 0 }, [runId]);
      expect(res.removed).toEqual([]);
      await expect(store.readMeta(runId)).resolves.toMatchObject({ runId });
    } finally {
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('uses own-property checks for required, properties, and additionalProperties', () => {
    expect(
      validateJsonSchema(
        { constructor: 'x' },
        { type: 'object', properties: {}, additionalProperties: false },
      ),
    ).toEqual(['$.constructor: not allowed']);

    expect(validateJsonSchema({}, { type: 'object', required: ['toString'] })).toEqual([
      '$.toString: required',
    ]);

    expect(
      validateJsonSchema({}, { type: 'object', properties: { toString: { type: 'string' } } }),
    ).toEqual([]);
  });
});
