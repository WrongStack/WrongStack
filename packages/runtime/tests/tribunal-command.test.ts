import { describe, expect, it, vi } from 'vitest';

// The authors log is read before a session-target review starts. Holding that read
// open puts two requests in the window where the one-review guard must already hold.
const authors = vi.hoisted(() => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release: () => release(), reads: 0 };
});

vi.mock('@wrongstack/coordination', async (original) => ({
  ...(await original<object>()),
  fileAuthorStorageDir: () => '/profile/projects/repo',
  getFullLog: async () => {
    authors.reads++;
    await authors.gate;
    return { projectRoot: '/repo', entries: [] };
  },
}));

vi.mock('@wrongstack/builtin-plugins', async (original) => ({
  ...(await original<object>()),
  createTribunalGit: () => async () => ({ code: 0, stdout: '/repo\n', stderr: '' }),
}));

import { buildTribunalCommand } from '../src/tribunal/tribunal-command.js';

describe('/tribunal one-review guard', () => {
  it('refuses a second request that arrives while the first is still reading the authors log', async () => {
    const command = buildTribunalCommand({
      ensureReviewDirector: async () => null,
      getPaths: () =>
        ({
          globalRoot: '/profile',
          projectSlug: 'repo',
          projectRoot: '/repo',
          projectDir: '/profile/projects/repo',
        }) as never,
      getConfig: () => ({ provider: 'p', model: 'm' }) as never,
    });
    const ctx = { cwd: '/repo', session: { id: 'tab-1' } } as never;

    const first = command.run('', ctx);
    await vi.waitFor(() => expect(authors.reads).toBe(1));
    const second = command.run('', ctx);
    // Answered at once, without waiting on the first request's log read.
    const early = await Promise.race([
      second,
      new Promise((resolve) => setTimeout(() => resolve('blocked'), 500)),
    ]);
    authors.release();

    expect(early).toEqual({ message: expect.stringMatching(/already running/) });
    expect((await first)?.message).toMatch(/has not written any files/);
    expect(authors.reads).toBe(1);

    // The claim is released with the run.
    const third = await command.run('', ctx);
    expect(third?.message).toMatch(/has not written any files/);
  });
});
