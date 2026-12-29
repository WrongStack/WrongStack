import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RemediationTab } from '../../src/components/TechStackView/RemediationTab';
import type { TechStackSnapshot, TechStackUpgradePlan } from '../../src/stores/techstack-store';
import { useTechStackStore } from '../../src/stores/techstack-store';

const store = () => useTechStackStore.getState();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
const snapshot = (id: string) => ({ id, dependencies: [], findings: [] }) as never;
const plan = (snapshotId: string, targetVersion: string): TechStackUpgradePlan => ({
  snapshotId,
  generatedAt: `2026-12-01T00:00:00Z#${snapshotId}`,
  warning: '',
  summary: { total: 1, patch: 0, minor: 1, major: 0, replace: 0, remove: 0, investigate: 0 },
  items: [
    {
      dependencyName: 'left',
      ecosystem: 'npm',
      workspaceId: 'w',
      action: 'upgrade_minor',
      severity: 'low',
      rationale: 'r',
      currentVersion: '1.0.0',
      targetVersion,
      executable: true,
    },
  ],
});
const planAnswer = (value: TechStackUpgradePlan) =>
  json({ plan: value, preview: { dryRun: true, items: [] } });
const applyButton = () => screen.getByRole('button', { name: /apply selected/i });

beforeEach(() => store().clear());
afterEach(() => {
  cleanup();
  store().clear();
  vi.unstubAllGlobals();
});

it('replaces the plan when a new snapshot arrives', async () => {
  let current = plan('s1', '1.1.0');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => planAnswer(current)),
  );
  store().setSnapshot(snapshot('s1'));
  const { container } = render(<RemediationTab />);
  await settle();
  expect(container.textContent).toContain('1.1.0');
  current = plan('s2', '1.9.0');
  act(() => store().setSnapshot(snapshot('s2')));
  await settle();
  expect(container.textContent).toContain('1.9.0');
  expect(container.textContent).not.toContain('1.1.0');
});

it('ignores a plan of the earlier snapshot that arrives late', async () => {
  const replies: Array<(response: Response) => void> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>((resolve) => replies.push(resolve))),
  );
  store().setSnapshot(snapshot('s1'));
  render(<RemediationTab />);
  await settle();
  act(() => store().setSnapshot(snapshot('s2')));
  await settle();
  expect(replies).toHaveLength(2);
  await act(async () => replies[1]!(planAnswer(plan('s2', '1.9.0'))));
  await settle();
  await act(async () => replies[0]!(planAnswer(plan('s1', '1.1.0'))));
  await settle();
  expect(store().remediationPlan?.snapshotId).toBe('s2');
});

it('sends the reviewed targets and reloads the plan when the engine refuses them', async () => {
  let current = plan('s1', '1.1.0');
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
    url.endsWith('/apply') ? json({ error: 'The plan changed' }, 409) : planAnswer(current),
  );
  vi.stubGlobal('fetch', fetchMock);
  store().setSnapshot(snapshot('s1'));
  const { container } = render(<RemediationTab />);
  await settle();
  current = plan('s2', '1.9.0');
  fireEvent.click(applyButton());
  await settle();
  const sent = fetchMock.mock.calls.find(([url]) => url.endsWith('/apply'))?.[1]?.body;
  expect(JSON.parse(String(sent))).toEqual({
    approvedItems: ['w:npm:left:upgrade_minor'],
    expectedSnapshotId: 's1',
    expectedItems: plan('s1', '1.1.0').items,
  });
  expect(screen.getByRole('alert').textContent).toContain('The plan changed');
  expect(container.textContent).toContain('1.9.0');
});

it('leaves major upgrades for the person to select', async () => {
  const base = plan('s1', '1.1.0');
  const major = {
    ...base.items[0]!,
    dependencyName: 'big',
    action: 'upgrade_major' as const,
    targetVersion: '2.0.0',
  };
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
    planAnswer({ ...base, items: [...base.items, major] }),
  );
  vi.stubGlobal('fetch', fetchMock);
  store().setSnapshot(snapshot('s1'));
  render(<RemediationTab />);
  await settle();
  expect(applyButton().textContent).toContain('(1)');
  fireEvent.click(screen.getByRole('button', { pressed: false }));
  expect(applyButton().textContent).toContain('(2)');
});

it('says why an approved item did not run, and only for those', async () => {
  const two = plan('s1', '1.1.0');
  const items = [
    ...two.items,
    { ...two.items[0]!, dependencyName: 'right' },
    { ...two.items[0]!, dependencyName: 'manual', executable: false },
  ];
  const full = { ...two, items };
  const result = {
    dryRun: false,
    items: [
      { dependencyName: 'left', status: 'failed', detail: 'peer conflict' },
      { dependencyName: 'right', status: 'skipped', detail: 'policy changed' },
      { dependencyName: 'manual', status: 'skipped', detail: 'Not approved' },
    ],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith('/apply') ? json({ plan: full, result }) : planAnswer(full),
    ),
  );
  store().setSnapshot({ id: 's1' } as TechStackSnapshot);
  const { container } = render(<RemediationTab />);
  await settle();
  fireEvent.click(applyButton());
  await settle();
  expect(container.textContent).toContain('peer conflict');
  expect(container.textContent).toContain('policy changed');
  expect(container.textContent).not.toContain('Not approved');
});

it('asks for a new analysis after something was installed, and only then', async () => {
  let status = 'failed';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const current = plan('s1', '1.1.0');
      const items = [{ dependencyName: 'left', status, detail: 'd' }];
      return url.endsWith('/apply')
        ? json({ plan: current, result: { dryRun: false, items } })
        : planAnswer(current);
    }),
  );
  store().setSnapshot(snapshot('s1'));
  const onApplied = vi.fn();
  const { rerender } = render(<RemediationTab onApplied={onApplied} />);
  await settle();
  fireEvent.click(applyButton());
  await settle();
  expect(onApplied).not.toHaveBeenCalled();
  status = 'applied';
  fireEvent.click(applyButton());
  await settle();
  expect(onApplied).toHaveBeenCalledTimes(1);
  // The shown plan is out of date until the analysis ends.
  rerender(<RemediationTab onApplied={onApplied} busy />);
  expect((applyButton() as HTMLButtonElement).disabled).toBe(true);
});
