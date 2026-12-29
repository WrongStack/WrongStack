// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ProjectTechStack } from '../src/ProjectTechStack';
import { TechStackRemediation } from '../src/TechStackRemediation';
import { TechStackTrends } from '../src/TechStackTrends';

vi.mock('../src/desktop-i18n', () => {
  const text = { t: (key: string) => key, i18n: { language: 'en' } };
  return { useDesktopText: () => text };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let unmount = async () => {};
async function show(element: ReactElement) {
  const host = document.createElement('div');
  const root = createRoot(host);
  unmount = async () => act(async () => root.unmount());
  await act(async () => root.render(element));
  await act(async () => {});
  return host;
}
afterEach(() => unmount());

it('does not show an unmeasured count as zero', async () => {
  const point = (snapshotId: string, counts: Record<string, number>) => ({
    snapshotId,
    createdAt: '2026-01-01T00:00:00Z',
    dependencies: 9,
    outdated: 0,
    vulnerable: 0,
    ...counts,
  });
  const points = [
    point('checked', { checked: 9, registryChecked: 9 }),
    point('offline', { checked: 0, registryChecked: 0 }),
    point('advisories only', { checked: 9, registryChecked: 0 }),
    point('older engine', { outdated: 2 }),
  ];
  const http = async () => ({ trend: { snapshots: 4, points, dependencies: [] } });
  const host = await show(<TechStackTrends http={http} snapshotId="s" />);
  const rows = [...host.querySelector('tbody')!.querySelectorAll('tr')].map((row) =>
    [...row.querySelectorAll('td')].slice(2).map((cell) => cell.textContent),
  );
  const none = 'techTrends.notReported';
  expect(rows).toEqual([
    ['0', '0'],
    [none, none],
    [none, '0'],
    ['2', none],
  ]);
});

it('offers only the plan items the engine can execute', async () => {
  const item = (dependencyName: string, extra = {}) => ({
    dependencyName,
    ecosystem: 'npm',
    workspaceId: 'w',
    action: 'upgrade_minor',
    severity: 'low',
    ...extra,
  });
  const items = [
    item('ready', { executable: true }),
    item('manual', { action: 'investigate', executable: false }),
    item('from-an-older-engine'),
  ];
  const plan = { snapshotId: 's', generatedAt: '2026-01-01T00:00:00Z', items };
  const http = async () => ({ plan });
  const host = await show(<TechStackRemediation http={http} snapshotId="s" onChanged={() => {}} />);
  const boxes = [...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  expect(boxes.map((box) => box.disabled)).toEqual([false, true, false]);
});

it('renders a long dependency list in steps, from the top for each search', async () => {
  const dependencies = Array.from({ length: 1000 }, (_, i) => ({
    id: `d${i}`,
    name: `pkg-${i}`,
    ecosystem: 'npm',
    workspaceId: 'w',
    direct: true,
    scope: 'runtime',
    status: 'current',
    locked: '1.0.0',
  }));
  const snapshot = { id: 's', createdAt: '2026-01-01T00:00:00Z', dependencies };
  const http = async (url: string) =>
    url.endsWith('/snapshot') ? { snapshot, stale: false } : { available: false };
  const host = await show(
    <ProjectTechStack http={http} projectId="p" events={{}} onOpenFile={() => {}} />,
  );
  const rows = () => [...host.querySelectorAll('.tech-dependencies-table tbody tr')];
  const scroll = async (top: number) => {
    const box = host.querySelector('.tech-dependencies-table')!.parentElement!;
    for (const [name, value] of [
      ['scrollHeight', 9000],
      ['clientHeight', 600],
      ['scrollTop', top],
    ] as const)
      Object.defineProperty(box, name, { value, configurable: true });
    await act(async () => box.dispatchEvent(new Event('scroll', { bubbles: true })));
  };
  const first = rows().length;
  expect(first).toBeLessThanOrEqual(200);
  await scroll(100);
  expect(rows()).toHaveLength(first);
  for (let i = 0; i < 10; i++) await scroll(8400);
  expect(rows()).toHaveLength(1000);
  const input = host.querySelector<HTMLInputElement>('.tech-filters input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'pkg');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(rows()).toHaveLength(first);
  expect(rows()[0]?.textContent).toContain('pkg-0');
});

it('analyzes the project again after an upgrade was installed', async () => {
  const item = {
    dependencyName: 'left',
    ecosystem: 'npm',
    workspaceId: 'w',
    action: 'upgrade_minor',
    severity: 'low',
    executable: true,
  };
  const plan = { snapshotId: 's', generatedAt: '2026-01-01T00:00:00Z', items: [item] };
  let status = 'failed';
  const analyses: unknown[] = [];
  const http = async (path: string, _method?: string, body?: unknown) => {
    if (path.endsWith('/snapshot'))
      return { snapshot: { id: 's', dependencies: [], findings: [], workspaces: [] } };
    if (path.endsWith('/models')) return { available: false };
    if (path.endsWith('/apply'))
      return { result: { dryRun: false, items: [{ dependencyName: 'left', status }] } };
    if (path.endsWith('/remediation')) return { plan };
    if (path.endsWith('/analyze')) analyses.push(body);
    return path.includes('/jobs/') ? { job: { status: 'enriching' } } : { jobId: 'j' };
  };
  const host = await show(
    <ProjectTechStack http={http} projectId="after-apply" events={{}} onOpenFile={() => {}} />,
  );
  const press = async (text: string) => {
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
    await act(async () => button!.click());
    await act(async () => {});
  };
  await press('techStack.view.remediation');
  const apply = async () => {
    await act(async () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await press('techRemedy.review');
    await press('techRemedy.execute');
  };
  await apply();
  expect(analyses).toEqual([]);
  status = 'applied';
  await apply();
  expect(analyses).toEqual([{ depth: 'enrich' }]);
});
