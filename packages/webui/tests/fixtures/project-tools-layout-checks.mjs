import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const long = 'workspace-documentation-artifact-'.repeat(4);
const failure = `Catalog unavailable: ${long.repeat(3)}`;
const when = '2026-11-27T00:00:00Z';

async function fits(locator) {
  const size = await locator.evaluate((el) => ({ width: el.clientWidth, content: el.scrollWidth }));
  assert(size.content <= size.width + 1, `EXPECTED readable text; ACTUAL ${JSON.stringify(size)}`);
}

export async function checkProjectTools({ page, check, openView, width, theme, output }) {
  const tool = {
    name: long,
    description: 'Documentation artifact inventory.',
    revision: 'a'.repeat(64),
    effects: 'read',
  };
  let detailCalls = 0;
  let catalogCalls = 0;
  await page.route(
    (url) => url.pathname === '/api/project-kit',
    (route) => {
      if (new URL(route.request().url()).searchParams.has('name')) {
        detailCalls++;
        return route.fulfill(
          detailCalls === 1
            ? { status: 503, json: { error: failure } }
            : {
                json: {
                  kit: {
                    ...tool,
                    guide: long.repeat(2),
                    files: [`docs/${long}.md`],
                    entry: 'index.mjs',
                    timeoutMs: 2000,
                    verified: true,
                    inputSchema: { type: 'object' },
                    outputSchema: { type: 'object' },
                    tests: [],
                    history: [],
                  },
                },
              },
        );
      }
      catalogCalls++;
      return route.fulfill({
        json: { projectRoot: '/visual-fixture', tools: [tool], invalid: [] },
      });
    },
  );
  const kit = await openView('project-kit');
  await check('Project Kit detail error is readable and retry keeps the catalog', async () => {
    const row = kit.getByRole('button', { name: new RegExp(long) });
    await expect(row).toBeVisible();
    await row.press('Enter');
    const back = kit.getByRole('button', { name: 'Project tools', exact: true });
    if (width < 768) await expect(back).toBeFocused();
    const alert = kit.getByRole('alert');
    await expect(alert).toContainText(failure);
    await fits(alert.getByText(failure, { exact: true }));
    await kit.getByRole('button', { name: 'Retry', exact: true }).press('Enter');
    await expect(kit.getByRole('heading', { name: long, exact: true })).toBeVisible();
    assert.equal(catalogCalls, 1);
    assert.equal(detailCalls, 2);
    const guide = kit.getByText(long.repeat(2), { exact: true });
    await fits(guide);
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `project-kit-populated-${theme}-${width}.png`),
    });
    if (width < 768) {
      await expect(back).toBeFocused();
      await back.press('Enter');
      await expect(row).toBeFocused();
    }
  });

  const packageName = `@fixture/${long}`;
  const manifest = `packages/${long}/package.json`;
  let fail = true;
  await page.route('**/api/techstack/models', (route) =>
    route.fulfill({ json: { available: false, candidates: [] } }),
  );
  const dependency = {
    id: 'docs-fixture',
    workspaceId: 'ws',
    ecosystem: 'npm',
    name: packageName,
    sourceType: 'registry',
    direct: true,
    scope: 'production',
    requested: long,
    installed: '1.0.0',
    status: 'current',
    evidence: [{ kind: 'manifest', source: manifest, retrievedAt: when }],
  };
  await page.route('**/api/techstack/snapshot', (route) =>
    fail
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({
          json: {
            stale: false,
            snapshot: {
              id: 'fixture-snapshot',
              projectId: 'fixture',
              targetRoot: '/visual-fixture',
              fingerprint: 'fixture',
              createdAt: when,
              adapterVersion: 'fixture',
              coverage: 'partial',
              workspaces: [
                {
                  id: 'ws',
                  relativeRoot: '.',
                  ecosystem: 'npm',
                  manifests: [manifest],
                  lockfiles: [],
                  confidence: 1,
                  coverage: 'partial',
                },
              ],
              dependencies: [dependency],
              findings: [],
            },
          },
        }),
  );
  const stack = await openView('techstack');
  await check('Tech Stack snapshot retry and long dependency details', async () => {
    const alert = stack.getByRole('alert');
    await expect(alert).toContainText('HTTP 503');
    fail = false;
    await stack.getByRole('button', { name: 'Retry', exact: true }).press('Enter');
    await expect(stack.getByRole('heading', { level: 1 })).toBeFocused();
    const row = stack.getByRole('button', { name: new RegExp(packageName) });
    await expect(row).toBeInViewport();
    if (width < 768) {
      const controls = stack.getByRole('button', { name: 'Run controls', exact: true });
      await expect(controls).toHaveAttribute('aria-expanded', 'false');
      await controls.press('Enter');
      await expect(stack.getByRole('combobox', { name: 'Model', exact: true })).toBeVisible();
      await controls.press('Enter');
      await expect(row).toBeInViewport();
    }
    await row.press('Enter');
    const detail = stack.getByRole('region', { name: 'Dependency detail', exact: true });
    const box = await detail.boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= width + 1, 'Dependency pane fits viewport');
    await fits(detail.getByRole('heading', { name: packageName, exact: true }));
    await fits(detail.getByText(long, { exact: true }));
    await fits(detail.getByText(manifest, { exact: true }));
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `techstack-populated-${theme}-${width}.png`),
    });
    if (width < 768) {
      const back = detail.getByRole('button', { name: 'Back to dependency list' });
      await expect(back).toBeFocused();
      await back.press('Enter');
      await expect(row).toBeFocused();
    }
  });
}
