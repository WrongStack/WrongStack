// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { FileActivity } from '../src/atlas/codemap-activity-store.js';
import { useCodeMapGraphLoader } from '../src/atlas/use-code-map-graph-loader.js';
import { SurfaceHostProvider } from '../src/host.js';

const operation = (toolUseId: string, filePath: string): FileActivity => ({
  id: toolUseId,
  toolUseId,
  filePath,
  type: 'edit',
  toolName: 'edit',
  summary: 'edit',
  timestamp: 1,
  status: 'active',
  line: 5,
});
const graph = (node: Record<string, unknown>) =>
  new Response(JSON.stringify({ nodes: [node], edges: [] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
const scope = { level: 'packages' } as const;
const t = ((_key: string, options?: { defaultValue?: string }) =>
  options?.defaultValue ?? '') as never;
const ignore = (() => undefined) as never;

it('keeps an in-flight symbol lookup when another tool starts, and drops it on unmount', async () => {
  (globalThis as Record<string, unknown>)['IS_REACT_ACT_ENVIRONMENT'] = true;
  const held = new Map<string, () => void>();
  const host = {
    getClient: () => null,
    fetch: (input: RequestInfo | URL) => {
      const file = new URL(String(input), 'http://atlas.local').searchParams.get('file');
      if (!file) return Promise.resolve(graph({ id: 'root', label: 'root', kind: 'package' }));
      return new Promise<Response>((resolve) => {
        held.set(file, () =>
          resolve(graph({ id: `${file}#fn`, label: 'fn', kind: 'symbol', file, line: 1 })),
        );
      });
    },
  } as never;
  const resolveSymbol = vi.fn();
  function Harness({ operations }: { operations: FileActivity[] }) {
    const pendingSelection = useRef<string | null>(null);
    useCodeMapGraphLoader({
      scope,
      currentScopeKey: 'packages',
      t,
      pendingSelection,
      setSelectedId: ignore,
      activeOperations: operations,
      resolveActivitySymbol: resolveSymbol,
    });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const show = (operations: FileActivity[]) =>
    act(async () => {
      root.render(
        <SurfaceHostProvider host={host}>
          <Harness operations={operations} />
        </SurfaceHostProvider>,
      );
    });
  const release = (file: string) =>
    act(async () => {
      held.get(file)!();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  const edit = operation('edit-1', 'src/a.ts');
  await show([edit]);
  await show([edit, operation('edit-2', 'src/b.ts')]);
  await release('src/a.ts');
  expect(resolveSymbol).toHaveBeenCalledWith(
    'edit-1',
    'src/a.ts',
    expect.objectContaining({ id: 'src/a.ts#fn' }),
  );
  await act(async () => root.unmount());
  await release('src/b.ts');
  expect(resolveSymbol).toHaveBeenCalledTimes(1);
});
