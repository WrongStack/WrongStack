import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { withFileLock } from '@wrongstack/core/utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AllowAllIntakeAuthorizer } from '../src/authorization.js';
import { RequirementIntakeService } from '../src/service.js';
import { RequirementIntakeStore } from '../src/store.js';

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'intake-index-lock-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('index lock unavailable after the record is durable (F3071)', () => {
  it('keeps the saved record visible to status-filtered listings', async () => {
    const ctx = { id: 'user_1', type: 'user', projectId: 'proj_1' } as const;
    // lockTimeoutMs 0: a contended lock fails at once, the same path as a 15 s timeout.
    const store = new RequirementIntakeStore({ baseDir: dir, lockTimeoutMs: 0 });
    const service = new RequirementIntakeService({
      store,
      authorizer: new AllowAllIntakeAuthorizer(),
    });
    const { record } = await service.createIntake(
      { projectId: 'proj_1', originalRequest: 'Add dark mode', requestedBy: 'user_1' },
      ctx,
    );
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held!: () => void;
    const isHeld = new Promise<void>((resolve) => {
      held = resolve;
    });
    const holder = withFileLock(path.join(dir, '_index.json'), async () => {
      held();
      await gate;
    });
    await isHeld;
    await expect(service.submitIntake(record.id, ctx)).rejects.toThrow();
    release();
    await holder;

    expect((await store.load(record.id))?.status).toBe('submitted');
    expect(await service.listIntakes('proj_1', ctx, { statuses: ['submitted'] })).toHaveLength(1);
    expect(await service.listIntakes('proj_1', ctx, { statuses: ['draft'] })).toHaveLength(0);
  });
});
