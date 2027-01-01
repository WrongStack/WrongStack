import { describe, expect, it } from 'vitest';
import { applyAnswerToRecord } from '../src/service-helpers.js';
import { generateSuggestions } from '../src/service-suggestions.js';
import { validateAttachmentInput } from '../src/validation.js';

describe('Wave 15B requirement-intake regressions (F1257-F1259)', () => {
  it('F1257: applyAnswerToRecord reopens priority question when set back to unspecified', () => {
    const rec = {
      id: 'int-1',
      projectId: 'p1',
      title: 'Test',
      rawInput: 'test',
      status: 'collecting_information',
      priority: 'unspecified',
      fieldSources: {},
      questions: [
        { id: 'q-prio', field: 'priority', question: 'What priority?', status: 'unanswered' },
      ],
      answers: [],
      constraints: [],
      targetUsers: [],
      nonGoals: [],
      acceptanceCriteria: [],
      attachments: [],
      relatedResources: [],
      llmSuggestions: [],
      history: [],
      createdAt: 1,
      updatedAt: 1,
    } as never;

    applyAnswerToRecord(rec, { field: 'priority', answer: 'high' }, 'u1', 100);
    applyAnswerToRecord(rec, { field: 'priority', answer: 'unspecified' }, 'u1', 200);
    const r = rec as { priority: string; questions: Array<{ status: string; answer?: string }> };
    expect(r.priority).toBe('unspecified');
    expect(r.questions[0]?.status).toBe('unanswered');
    expect(r.questions[0]?.answer).toBeUndefined();
  });

  it('F1258: validateAttachmentInput rejects NUL bytes in link URLs', () => {
    expect(() =>
      validateAttachmentInput({ name: 'doc', kind: 'link', url: 'https://example.com/a\0b' }),
    ).toThrow();
  });

  it('F1259: generateSuggestions does not emit information_requested when all questions are truncated by MAX_SUGGESTIONS', async () => {
    const record: Record<string, unknown> = {
      id: 'int-1',
      projectId: 'p1',
      title: 'Test',
      rawInput: 'raw',
      status: 'draft',
      priority: 'unspecified',
      questions: [],
      answers: [],
      constraints: [],
      targetUsers: [],
      nonGoals: [],
      acceptanceCriteria: [],
      attachments: [],
      relatedResources: [],
      llmSuggestions: [],
      history: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const emitted: string[] = [];
    let recordedAction = '';
    const host = {
      requireRecord: async () => record,
      store: {
        update: async (_id: string, opts: { action: string }, mutator: (r: unknown) => void) => {
          mutator(record);
          recordedAction = opts.action;
          return record;
        },
      },
      assertMutable: () => {},
      generator: {
        generate: async () => ({
          extracted_constraints: Array.from({ length: 50 }, (_, i) => `c-${i}`),
          extracted_target_users: Array.from({ length: 50 }, (_, i) => `u-${i}`),
          suggested_questions: [{ field: 'custom_q', question: 'Need more info?' }],
        }),
      },
      metrics: { increment: () => {} },
      logger: { info: () => {}, warn: () => {} },
      emit: (event: string) => emitted.push(event),
    };
    const stored = await generateSuggestions(host as never, 'int-1', {
      id: 'u1',
      type: 'user',
      projectId: 'p1',
    });
    expect(stored.some((s) => s.kind === 'question')).toBe(false);
    expect(recordedAction).toBe('suggestions_added');
    expect(emitted[0]).toBe('RequirementIntakeUpdated');
  });
});
