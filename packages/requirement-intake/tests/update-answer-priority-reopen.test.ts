import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AllowAllIntakeAuthorizer,
  RequirementIntakeService,
  RequirementIntakeStore,
} from '../src/index.js';

describe('RequirementIntakeService.updateAnswer priority reopen (F3150)', () => {
  it('reopens the priority question when priority is updated to unspecified and preserves it on non-concrete text', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'intake-priority-reopen-'));
    try {
      const store = new RequirementIntakeStore({ storageDir: dir });
      const service = new RequirementIntakeService({
        store,
        authorizer: new AllowAllIntakeAuthorizer(),
      });
      const ctx = { id: 'u1', type: 'user' as const, projectId: 'p1' };
      const { record } = await service.createIntake(
        { projectId: 'p1', originalRequest: 'Export audit logs', requestedBy: 'u1' },
        ctx,
      );

      const answered = await service.addAnswer(
        record.id,
        { field: 'priority', answer: 'high' },
        ctx,
      );
      const ansId = answered.answers[0]?.id;
      expect(ansId).toBeDefined();

      // Non-priority text keeps priority as 'high' and keeps question answered.
      const kept = await service.updateAnswer(record.id, ansId!, { answer: 'not sure' }, ctx);
      expect(kept.priority).toBe('high');
      expect(kept.questions.find((q) => q.field === 'priority')?.status).toBe('answered');

      // Explicit 'unspecified' clears priority and reopens the priority question.
      const cleared = await service.updateAnswer(record.id, ansId!, { answer: 'unspecified' }, ctx);
      expect(cleared.priority).toBe('unspecified');
      const clearedQ = cleared.questions.find((q) => q.field === 'priority');
      expect(clearedQ?.status).toBe('unanswered');
      expect(clearedQ?.answer).toBeUndefined();
      const pending = await service.pendingQuestions(record.id, ctx);
      expect(pending.some((q) => q.field === 'priority')).toBe(true);

      // Re-answering with a concrete priority marks the question answered again.
      const reanswered = await service.updateAnswer(record.id, ansId!, { answer: 'critical' }, ctx);
      expect(reanswered.priority).toBe('critical');
      expect(reanswered.questions.find((q) => q.field === 'priority')?.status).toBe('answered');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
