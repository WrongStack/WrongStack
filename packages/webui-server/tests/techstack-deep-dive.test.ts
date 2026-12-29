import { expect, it, vi } from 'vitest';

// The deep dive normally searches the web first; these tests must not.
vi.mock('@wrongstack/techstack', async (original) => ({
  ...(await original<typeof import('@wrongstack/techstack')>()),
  createToolSearch: () => async () => [],
}));

import { handleTechStackDependencyResearch } from '../src/server/techstack-handlers.js';

async function ask(text: string) {
  const complete = vi.fn(async () => ({ content: [{ type: 'text', text }] }));
  const answer = { status: 0, body: '' };
  const dependency = {
    id: 'd',
    workspaceId: 'w',
    ecosystem: 'npm',
    name: 'react',
    locked: '17.0.2',
    latestStable: '19.0.0',
    status: 'update_available_breaking',
    direct: true,
    sourceType: 'registry',
    scope: 'runtime',
    evidence: [],
  };
  await handleTechStackDependencyResearch(
    {
      writeHead: (status: number) => {
        answer.status = status;
      },
      end: (body: string) => {
        answer.body = body;
      },
    } as never,
    {
      projectId: 'p',
      store: {
        getSnapshot: () => ({ dependencies: [dependency] }),
        getCachedResearch: () => [],
        setCachedResearch: vi.fn(),
      },
      getLlm: () => ({ provider: { id: 'fake', capabilities: {}, complete }, model: 'm' }),
    } as never,
    'd',
  );
  expect(complete).toHaveBeenCalled();
  return { status: answer.status, body: JSON.parse(answer.body) };
}

it('says so when the model gave no readable answer', async () => {
  const { status, body } = await ask('I cannot help with that.');
  expect(status).toBe(502);
  expect(body.error).toMatch(/no usable answer/i);
});

it('accepts an answer that has no finding', async () => {
  expect(await ask('{"findings":[]}')).toMatchObject({ status: 200, body: { findings: [] } });
});
