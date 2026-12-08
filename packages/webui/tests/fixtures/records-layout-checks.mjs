import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const date = '2026-11-27T00:00:00Z';
const longTitle = 'WorkspaceArtifactDocumentationReview'.repeat(4);
const originalRequest = `Keep this exact reference:\n${longTitle.repeat(2)}\nThen update the documentation.`;
const githubItem = {
  author: 'fixture-author',
  comments: 2,
  createdAt: date,
  updatedAt: date,
  state: 'open',
};

/** Render the production record views with fixture data at their HTTP boundary. */
export async function checkRecordViews({ page, check, openView, output, theme, width }) {
  await page.route(
    (url) => url.pathname === '/api/github/labels',
    (route) => route.fulfill({ json: { labels: [] } }),
  );
  await page.route(
    (url) => url.pathname === '/api/github',
    (route) =>
      route.fulfill({
        json: {
          status: 'ok',
          projectRoot: '/visual-fixture',
          repository: 'workspace/docs',
          tokenSource: 'none',
          fetchedAt: date,
          truncated: { pulls: false, issues: false },
          pulls: [
            {
              ...githubItem,
              number: 12,
              title: longTitle,
              url: 'https://github.com/workspace/docs/pull/12',
              labels: [{ name: 'documentationreview'.repeat(2), color: '0e8a16' }],
              draft: false,
              merged: false,
              headRef: 'docs/refresh',
              baseRef: 'main',
            },
          ],
          issues: [
            {
              ...githubItem,
              number: 7,
              title: 'Update the installation guide',
              url: 'https://github.com/workspace/docs/issues/7',
              labels: [],
            },
          ],
        },
      }),
  );
  const github = await openView('github');
  await check('GitHub list fits long titles and labels', async () => {
    const row = github.getByRole('button', { name: new RegExp(longTitle) });
    const size = await row.evaluate((el) => ({ width: el.clientWidth, content: el.scrollWidth }));
    assert(
      size.content <= size.width + 1,
      `EXPECTED pull request title and labels within the row; ACTUAL ${JSON.stringify(size)}`,
    );
  });
  await check('GitHub filter leaves room to read a search query', async () => {
    const filter = github.getByRole('textbox', { name: /Filter by title/ });
    const widthOfInput = async () => (await filter.boundingBox()).width;
    assert((await widthOfInput()) >= 96, 'EXPECTED readable filter field before typing');
    await filter.fill('documentation');
    try {
      await expect(github.getByRole('button', { name: 'Search GitHub' })).toBeVisible();
      assert((await widthOfInput()) >= 96, 'EXPECTED readable filter field beside Search GitHub');
    } finally {
      await filter.clear();
    }
  });
  await check('GitHub tabs support arrow keys and label the list', async () => {
    const pulls = github.getByRole('tab', { name: /^Pull requests/ });
    const issues = github.getByRole('tab', { name: /^Issues/ });
    await expect(pulls).toHaveAttribute('aria-selected', 'true');
    await pulls.focus();
    await page.keyboard.press('ArrowRight');
    await expect(issues).toBeFocused({ timeout: 1000 });
    await expect(issues).toHaveAttribute('aria-selected', 'true');
    await expect(pulls).toHaveAttribute('tabindex', '-1');
    const panel = github.getByRole('tabpanel', { name: /^Issues/ });
    await expect(
      panel.getByRole('button', { name: /Update the installation guide/ }),
    ).toBeVisible();
    await expect(issues).toHaveAttribute('aria-controls', await panel.getAttribute('id'));
    await page.keyboard.press('ArrowLeft');
    await expect(pulls).toBeFocused();
    await expect(github.getByRole('tabpanel', { name: /^Pull requests/ })).toBeVisible();
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `github-records-${theme}-${width}.png`),
    });
  });

  const body = `Documentation fixture\n${longTitle.repeat(2)}`;
  await page.route('**/api/github/item?*', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        repository: 'workspace/docs',
        tokenSource: 'none',
        item: {
          ...githubItem,
          kind: 'pull',
          number: 12,
          title: longTitle,
          url: 'https://github.com/workspace/docs/pull/12',
          labels: [],
          body,
          pull: {
            draft: false,
            merged: false,
            mergeable: true,
            mergeableState: 'clean',
            headRef: 'docs/refresh',
            baseRef: 'main',
            headSha: 'a'.repeat(40),
            fromFork: false,
            additions: 3,
            deletions: 1,
            changedFiles: 0,
            files: [],
            checks: [],
            reviews: [],
            lineComments: [],
          },
        },
      },
    }),
  );
  await check('GitHub detail fits and mobile Back restores keyboard focus', async () => {
    const filter = github.getByRole('textbox', { name: /Filter by title/ });
    await filter.fill('documentation');
    const row = github.getByRole('button', { name: new RegExp(longTitle) });
    await row.press('Enter');
    const detail = github.getByRole('article', { name: 'Details' });
    const heading = detail.getByRole('heading', { name: new RegExp(longTitle) });
    await expect(heading).toBeVisible();
    for (const locator of [heading, detail.getByText(body, { exact: true })]) {
      const { width, content } = await locator.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
      }));
      assert(content <= width + 1, 'GitHub detail text fits without horizontal scrolling');
    }
    await expect(detail.getByRole('link', { name: 'Open on GitHub' })).toBeInViewport();
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `github-detail-${theme}-${width}.png`),
    });
    if (width < 768) {
      const back = detail.getByRole('button', { name: 'Back', exact: true });
      await expect(back).toBeFocused();
      await back.press('Enter');
      await expect(row).toBeFocused();
      await expect(row).toBeInViewport();
      await expect(filter).toHaveValue('documentation');
    }
  });

  const intakeId = 'intake-workspace-artifact-documentation-review';
  await page.route('**/api/requirement-intakes', (route) =>
    route.fulfill({
      json: {
        projectId: 'visual-fixture',
        intakes: [
          {
            id: 'control-record',
            title: 'Update the quick start',
            requestType: 'feature',
            status: 'draft',
            priority: 'medium',
            updatedAt: Date.parse(date),
          },
          {
            id: intakeId,
            title: longTitle,
            originalRequest,
            requestType: 'infrastructure',
            status: 'collecting_information',
            priority: 'high',
            isVibeMode: true,
            updatedAt: Date.parse(date),
          },
        ],
      },
    }),
  );
  const intake = await openView('intake');
  const records = intake.getByRole('region', { name: 'Intake records' });
  await check('intake record titles and badges reflow', async () => {
    await expect(records.getByRole('button', { name: /Update the quick start/ })).toBeVisible();
    const toggle = records.getByRole('button', { name: new RegExp(longTitle) });
    for (const locator of [
      toggle,
      toggle.getByText(longTitle, { exact: true }),
      toggle.getByText(intakeId, { exact: true }),
    ]) {
      const size = await locator.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
      }));
      assert(
        size.width > 0 && size.content <= size.width + 1,
        `EXPECTED record contents visible within the card; ACTUAL ${JSON.stringify(size)}`,
      );
    }
  });
  await check('intake original request wraps and expands from the keyboard', async () => {
    const toggle = records.getByRole('button', { name: new RegExp(longTitle) });
    await toggle.press('Enter');
    const request = records.getByText(originalRequest, { exact: true });
    const size = await request.evaluate((el) => ({
      width: el.clientWidth,
      content: el.scrollWidth,
    }));
    assert(
      size.content <= size.width + 1,
      `EXPECTED original request readable without horizontal scrolling; ACTUAL ${JSON.stringify(size)}`,
    );
    assert.equal(await request.textContent(), originalRequest);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const controlId = await toggle.getAttribute('aria-controls');
    assert(
      controlId &&
        (await page.evaluate((id) => document.getElementById(id)?.hidden === false, controlId)),
    );
    await request.scrollIntoViewIfNeeded();
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `intake-request-${theme}-${width}.png`),
    });
    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(request).toBeHidden();
  });
}
