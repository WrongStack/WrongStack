// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { RunOptions } from '../src/SddRunOptions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each([
  // branch, isolation wanted, warned
  ['', true, true],
  ['main', true, false],
  ['', false, false],
] as const)('branch %j with isolation %s warns: %s', async (branch, isolate, warned) => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const noop = () => {};
  await act(async () =>
    root.render(
      createElement(RunOptions, {
        slots: 4,
        setSlots: noop,
        isolate,
        setIsolate: noop,
        decompose: false,
        setDecompose: noop,
        model: { provider: '', model: '' },
        setModel: noop,
        command: async (type: string) => (type === 'git.info' ? { branch } : {}),
      }),
    ),
  );
  expect(host.textContent?.includes('No git repository was found here')).toBe(warned);
  await act(async () => root.unmount());
});
