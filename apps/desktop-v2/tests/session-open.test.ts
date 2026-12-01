import { describe, expect, it } from 'vitest';
import { sessionOpenParams } from '../src/session-open';

describe('new session open', () => {
  it('sends a different system prompt for each agent tab and none for a terminal', () => {
    const pro = sessionOpenParams({
      projectId: 'p1',
      kind: 'agent',
      title: '  ',
      workdir: '',
      promptVariant: 'pro',
    });
    const quick = sessionOpenParams({
      projectId: 'p1',
      kind: 'agent',
      title: 'Notes',
      workdir: 'packages',
      promptVariant: 'quick',
    });
    expect(pro).toEqual({ projectId: 'p1', kind: 'agent', systemPromptVariant: 'pro' });
    expect(quick).toEqual({
      projectId: 'p1',
      kind: 'agent',
      title: 'Notes',
      workdir: 'packages',
      systemPromptVariant: 'quick',
    });
    expect(pro['systemPromptVariant']).not.toBe(quick['systemPromptVariant']);
    expect(
      sessionOpenParams({
        projectId: 'p1',
        kind: 'terminal',
        title: '',
        workdir: '',
        promptVariant: 'lite',
      }),
    ).toEqual({ projectId: 'p1', kind: 'terminal' });
  });
});
