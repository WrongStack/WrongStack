import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useWebSocket', () => ({ useWebSocket: () => ({ client: null }) }));

import { NoRepositoryNote } from '@/components/NoRepositoryNote';
import { useGitInfoStore } from '@/stores';

afterEach(() => useGitInfoStore.getState().clear());

it('warns only when the server says that there is no repository', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  const root = createRoot(host);
  const info = { added: 0, deleted: 0, untracked: 0, behind: 0, ahead: 0, fetchedAt: 1 };
  const answer = (branch: string) =>
    act(async () => useGitInfoStore.getState().setInfo({ ...info, branch }));
  await act(async () => root.render(createElement(NoRepositoryNote)));
  expect(host.textContent).toBe('');
  await answer('');
  expect(host.querySelector('[role="note"]')?.textContent).toMatch(/\S/);
  await answer('main');
  expect(host.textContent).toBe('');
  await act(async () => root.unmount());
});
