import {
  appendWorkflowDraftContext,
  detectWorkflowTagCompletion,
  draftWorkflowTags,
  insertWorkflowTagCompletion,
  normalizeWorkflowDraft,
  preserveWorkflowTags,
  toggleWorkflowTag,
  workflowDraftTextEnd,
} from '@wrongstack/contracts/types/workflow-tags';
import { describe, expect, it } from 'vitest';

describe('composer workflow tags', () => {
  it('combines independent choices and replaces the opposite agent choice', () => {
    const plan = toggleWorkflowTag('Update the import pipeline.', ':plan:');
    const team = toggleWorkflowTag(plan, ':subagents:');
    const tracked = toggleWorkflowTag(team, ':kanban:');
    const solo = toggleWorkflowTag(tracked, ':solo:');

    expect(solo).toBe('Update the import pipeline.\n\n:plan: :kanban: :solo:');
    expect(draftWorkflowTags(toggleWorkflowTag(solo, ':plan:'))).toEqual([':kanban:', ':solo:']);
    expect(toggleWorkflowTag(plan, ':plan:')).toBe('Update the import pipeline.');
  });

  it('carries the original choices through references and refinement', () => {
    const draft = 'Update the import pipeline. :plan: :subagents:';
    const context = 'Referenced files: `import.ts`';
    const combined = appendWorkflowDraftContext(draft, context);
    expect(combined).toBe(`Update the import pipeline.\n\n${context}\n\n:plan: :subagents:`);
    expect(preserveWorkflowTags('Update CSV imports.\n\n:kanban:', combined)).toBe(
      'Update CSV imports.\n\n:plan: :subagents:',
    );
  });

  it('normalizes complete inline tags and lets the last agent choice win', () => {
    const draft = 'Update the importer. :subagents: :plan: :solo: :plan:  ';
    const normalized = 'Update the importer.\n\n:plan: :solo:';
    expect(normalizeWorkflowDraft(draft)).toBe(normalized);
    expect(normalizeWorkflowDraft(normalized)).toBe(normalized);
    expect(appendWorkflowDraftContext(draft, '')).toBe(normalized);
    expect(workflowDraftTextEnd(draft)).toBe('Update the importer.'.length);
  });

  it.each([
    '/bughunt :plan:',
    '> Example :plan:',
    'Include the literal ":plan:"',
    'Use `literal :plan:',
    '```text\n:plan:',
    '~~~text\nexample :kanban:\n~~~',
    '    :plan:',
    'Explain :plan: before running it',
  ])('preserves non-workflow text %s', (draft) => {
    expect(normalizeWorkflowDraft(draft)).toBe(draft);
    expect(draftWorkflowTags(draft)).toEqual([]);
  });

  it('keeps room for typing when a tag is selected on an empty draft', () => {
    const draft = toggleWorkflowTag('', ':plan:');
    const cursor = workflowDraftTextEnd(draft);
    expect(cursor).toBe(0);
    expect(`Check the importer.${draft}`).toBe('Check the importer.\n\n:plan:');
  });

  it('leaves quoted tags and plain messages alone', () => {
    const text = 'Explain this syntax.\n\n> :plan:';
    expect(draftWorkflowTags(text)).toEqual([]);
    expect(preserveWorkflowTags('Explain the syntax.', text)).toBe('Explain the syntax.');
    expect(appendWorkflowDraftContext(text, 'Context')).toBe(`${text}\n\nContext`);
    expect(draftWorkflowTags('```text\n:plan:')).toEqual([]);
  });

  it('completes a typed suffix into the workflow line and coalesces agent tags', () => {
    const draft = 'Update the importer. :pla';
    const match = detectWorkflowTagCompletion(draft, draft.length);
    expect(match?.tags).toEqual([':plan:']);
    const plan = insertWorkflowTagCompletion(draft, match!.start, ':plan:');
    expect(plan).toEqual({ text: 'Update the importer.\n\n:plan: ', cursor: plan.text.length });

    const chained = `${plan.text}:subagents: :so`;
    const solo = detectWorkflowTagCompletion(chained, chained.length);
    expect(solo?.tags).toEqual([':solo:']);
    expect(insertWorkflowTagCompletion(chained, solo!.start, ':solo:').text).toBe(
      'Update the importer.\n\n:plan: :solo: ',
    );
  });

  it.each(['/bughunt :pla', '> Example :pla', 'Use `example :pla', '```text\n:pla', '10:30'])(
    'keeps tag suggestions out of %s',
    (draft) => {
      expect(detectWorkflowTagCompletion(draft, draft.length)).toBeNull();
    },
  );

  it('does not replace a fragment before later draft text', () => {
    expect(detectWorkflowTagCompletion('Draft :pla with more text', 10)).toBeNull();
  });
});
