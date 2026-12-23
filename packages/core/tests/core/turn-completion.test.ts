import { expect, it, vi } from 'vitest';
import { createTurnCompletionPolicy } from '../../src/core/turn-completion.js';

it('bounds todo and extension steering independently before auto-continuation', async () => {
  const decide = createTurnCompletionPolicy();
  const extension = vi.fn(async () => 'hook');
  const input = { todo: () => 'reconcile', extension, continueRequested: true };
  for (let i = 0; i < 2; i++)
    expect(await decide(input)).toEqual({ kind: 'steer', message: 'reconcile' });
  expect(extension).not.toHaveBeenCalled();
  for (let i = 0; i < 3; i++)
    expect(await decide(input)).toEqual({ kind: 'steer', message: 'hook' });
  expect(await decide(input)).toEqual({ kind: 'continue' });
  expect(await decide({ ...input, continueRequested: false })).toEqual({ kind: 'finish' });
  expect(extension).toHaveBeenCalledTimes(3);
  expect(await createTurnCompletionPolicy()(input)).toEqual({
    kind: 'steer',
    message: 'reconcile',
  });
});
it('does not charge empty guards', async () => {
  const decide = createTurnCompletionPolicy();
  const input = {
    todo: () => undefined,
    extension: async () => undefined,
    continueRequested: false,
  };
  for (let i = 0; i < 4; i++) expect(await decide(input)).toEqual({ kind: 'finish' });
  expect(await decide({ ...input, todo: () => 'new work' })).toEqual({
    kind: 'steer',
    message: 'new work',
  });
});
