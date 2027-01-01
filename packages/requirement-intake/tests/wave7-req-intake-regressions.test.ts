import { describe, expect, it } from 'vitest';
import { reopenQuestionIfEmpty } from '../src/service-helpers.js';

describe('Wave 7 requirement-intake regressions (F1063)', () => {
  it('F1063: reopenQuestionIfEmpty reopens cleared field even when record.answers has historical entries', () => {
    const rec = {
      questions: [{ id: 'q1', field: 'business_goal', status: 'answered', answer: 'Ship v2' }],
      answers: [
        { id: 'a1', field: 'business_goal', answer: 'Ship v2', answeredAt: '2026-01-01T00:00:00Z' },
      ],
    };
    reopenQuestionIfEmpty(rec as never, 'business_goal');
    expect(rec.questions[0]?.status).toBe('unanswered');
    expect(rec.questions[0]?.answer).toBeUndefined();
  });
});
