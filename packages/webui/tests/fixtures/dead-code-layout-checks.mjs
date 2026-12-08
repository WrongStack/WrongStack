import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const file = `src/${'documentation-fixture-'.repeat(12)}.ts`;
const preview = /^Preview: 1 file\(s\) edited, 0 deleted$/;
const first = 'unusedDocumentationHelper';
const second = 'unusedReferenceHelper';

export async function checkDeadCode({ page, check, openView, width, theme, output }) {
  const requests = [];
  await page.route('**/api/deadcode/**', async (route) => {
    const url = new URL(route.request().url()).pathname;
    requests.push(url);
    if (url.endsWith('/backups')) return route.fulfill({ json: { backups: [] } });
    if (url.endsWith('/scan')) {
      return route.fulfill({
        json: {
          projectRoot: '/visual-fixture',
          findings: [first, second].map((name, index) => ({
            id: name,
            name,
            category: 'dead-export',
            confidence: 'high',
            file,
            line: index + 3,
            kind: 'function',
            reason: 'No imports in the synthetic project.',
            fix: 'remove-declaration',
          })),
          byCategory: { 'dead-export': 2 },
          warnings: [],
          stats: {
            files: 1,
            entryFiles: 1,
            reachableFiles: 1,
            exports: 2,
            parsedFiles: 1,
            cachedFiles: 0,
            durationMs: 2,
          },
        },
      });
    }
    if (url.endsWith('/preview')) {
      const { ids } = route.request().postDataJSON();
      assert.deepEqual(ids, [first]);
      return route.fulfill({
        json: {
          changes: [
            { file, action: 'edit', diff: `-export function ${first}() {}`, findingIds: ids },
          ],
          planned: ids,
          skipped: [],
          notes: [],
        },
      });
    }
    return route.fulfill({
      status: 501,
      json: { error: 'Unexpected operation in layout fixture' },
    });
  });
  const view = await openView('deadcode');
  await view.getByRole('button', { name: 'Scan', exact: true }).click();
  await view.getByRole('checkbox', { name: `dead-export ${first}` }).press('Space');
  await check('Dead Code file paths wrap and grouped selection reports a mixed state', async () => {
    const fileLabel = view.getByText(file, { exact: true });
    await expect(fileLabel).toBeVisible();
    const { width, content } = await fileLabel.evaluate((el) => ({
      width: el.clientWidth,
      content: el.scrollWidth,
    }));
    assert(content <= width + 1, 'Finding file path fits without truncation');
    const group = view.getByRole('checkbox', { name: file, exact: true });
    await expect(group).toHaveJSProperty('indeterminate', true);
    const filter = view.getByRole('textbox', { name: 'Filter by file or name' });
    await filter.fill(first);
    await expect(view.getByRole('checkbox', { name: `dead-export ${second}` })).toHaveCount(0);
    await filter.clear();
    await expect(group).toHaveJSProperty('indeterminate', true);
  });
  await check('Dead Code preview receives focus and returns it on close', async () => {
    const action = view.getByRole('button', { name: 'Preview', exact: true });
    await action.press('Enter');
    const heading = view.getByRole('heading', { name: preview });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    const panel = view.getByRole('region', { name: preview });
    const diff = panel.getByText(`-export function ${first}() {}`, { exact: true });
    await panel.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await expect(diff).toBeInViewport();
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `dead-code-preview-${theme}-${width}.png`),
    });
    await view.getByRole('button', { name: 'Apply…', exact: true }).press('Enter');
    const confirmation = view.getByRole('button', { name: 'Confirm and apply', exact: true });
    await expect(confirmation).toBeVisible();
    await panel.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(panel).toHaveCount(0);
    await expect(confirmation).toHaveCount(0);
    await expect(action).toBeFocused();
    assert(
      requests.every((url) => !url.endsWith('/apply')),
      'Opening a preview never applies a fix',
    );
  });
}
