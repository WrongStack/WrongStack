import { describe, expect, it } from 'vitest';
import { intakeInterviewIntent } from '../src/index.js';
import type { RequirementIntakeRecord } from '../src/types.js';

const record = (overrides: Partial<RequirementIntakeRecord> = {}) =>
  ({
    id: 'reqi_1',
    originalRequest: 'Add password reset by email.',
    priority: 'unspecified',
    targetUsers: [],
    constraints: [],
    providedContext: [],
    ...overrides,
  }) as RequirementIntakeRecord;

describe('intakeInterviewIntent', () => {
  it('is the request and its id when nothing else was collected', () => {
    expect(intakeInterviewIntent(record())).toBe(
      'Add password reset by email.\n\n(requirement reqi_1)',
    );
  });

  it('adds every collected fact after the request', () => {
    const intent = intakeInterviewIntent(
      record({
        businessGoal: 'Fewer support tickets',
        expectedOutcome: 'Users reset it themselves',
        scopeNotes: 'Web only',
        targetUsers: ['Customers'],
        constraints: ['No SMS'],
        providedContext: ['packages/auth'],
        priority: 'high',
      }),
    );
    expect(intent.startsWith('Add password reset by email.\n\n')).toBe(true);
    for (const fact of [
      'Business goal: Fewer support tickets',
      'Expected outcome: Users reset it themselves',
      'Scope notes: Web only',
      'Target user: Customers',
      'Constraint: No SMS',
      'Context: packages/auth',
      'Priority: high',
    ])
      expect(intent).toContain(`- ${fact}`);
  });

  it('keeps the text the operator edited', () => {
    const intent = intakeInterviewIntent(record({ constraints: ['No SMS'] }), ' Reset by email ');
    expect(intent.startsWith('Reset by email\n')).toBe(true);
    expect(intent).toContain('- Constraint: No SMS');
  });
});
