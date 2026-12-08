import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const reportId = 'docs-review-001';
const file = `docs/${'WorkspaceDocumentationArtifact'.repeat(4)}.md`;
const command = `bun run docs:check -- ${file}`;
const specTitle = 'WorkspaceDocumentationArtifactSpecification'.repeat(3);
const unavailable = `Documentation snapshot unavailable: ${'workspaceartifact'.repeat(8)}`;

export async function checkReviewAndSpecs({ page, check, openView, output, theme, width }) {
  await page.evaluate(
    ({ reportId, file, command, specTitle, unavailable }) => {
      const { client } = window.fixture;
      const send = client.send;
      const reviewedAt = '2026-11-27T00:00:00Z';
      const sessionId = 'fixture-docs-session';
      const spec = {
        id: 'spec-docs',
        displayId: 'SPEC-014',
        title: specTitle,
        status: 'active',
        total: 1,
        completed: 0,
      };
      const report = {
        id: reportId,
        reviewedAt,
        sessionId,
        agentId: 'docs-fixture',
        reviewerModel: 'fixture-reviewer',
        source: 'manual',
        reviewStatus: 'success',
        lifecycle: 'open',
        files: [{ path: file, status: 'modified' }],
        counts: { critical: 0, high: 0, medium: 0, low: 0 },
        totalFindings: 0,
        unparseableCount: 0,
        rawText: 'Documentation checks passed.',
        evidenceStatus: 'verified',
        evidenceChecks: [{ name: 'Documentation lint', command, ok: true }],
      };
      const replies = {
        'chimera.reports.list': {
          type: 'chimera.reports',
          payload: {
            reports: [
              { reportId, reviewedAt, sessionId, lifecycleStatus: 'open', totalFindings: 0 },
              {
                reportId: 'other-review',
                reviewedAt,
                sessionId,
                lifecycleStatus: 'completed',
                totalFindings: 0,
              },
            ],
          },
        },
        'chimera.report.get': {
          type: 'chimera.report.detail',
          payload: { report, findings: [], events: [] },
        },
        'specs.list': {
          type: 'specs.list',
          payload: {
            specs: [
              {
                ...spec,
                id: 'spec-control',
                displayId: 'SPEC-013',
                title: 'Update the quick start',
              },
              spec,
            ],
          },
        },
        'specs.get': {
          type: 'specs.detail',
          payload: {
            specId: spec.id,
            graphId: 'fixture-graph',
            title: spec.title,
            overview: 'Documentation refresh',
            status: 'active',
            total: 1,
            completed: 0,
            running: 0,
            pending: 1,
            columns: [
              {
                label: 'Documentation',
                tasks: [
                  {
                    id: 'review-docs-task',
                    shortId: 'DOC-1',
                    title: 'Review the documentation',
                    description: 'Check the quick start for accuracy.',
                    priority: 'medium',
                    type: 'docs',
                    status: 'pending',
                    displayStatus: 'pending',
                    deps: [],
                  },
                ],
              },
            ],
          },
        },
      };
      client.send = (message) => {
        const result = send(message);
        const reply =
          message.type === 'chimera.report.get' && message.payload.reportId === 'other-review'
            ? { type: 'chimera.report.detail', payload: { error: unavailable } }
            : replies[message.type];
        if (reply) queueMicrotask(() => client.emit(reply));
        return result;
      };
      window.fixture.restoreReviewTransport = () => {
        client.send = send;
      };
    },
    { reportId, file, command, specTitle, unavailable },
  );

  try {
    const chimera = await openView('chimera');
    const row = chimera.getByRole('button', { name: /docs-review-/ });
    await expect(chimera.getByRole('button', { name: /other-review/ })).toBeVisible();
    await row.press('Enter');
    await expect(chimera.getByRole('heading', { name: /Review Report/ })).toBeVisible();
    if (width < 768) {
      await check('Chimera report owns the mobile pane and Back restores focus', async () => {
        await expect(row).toBeHidden({ timeout: 1000 });
        const back = chimera.getByRole('button', { name: 'Back to reports' });
        await expect(back).toBeFocused();
        await back.press('Enter');
        await expect(row).toBeFocused();
        await row.press('Enter');
      });
    }
    await check('Chimera verification command and file path wrap inside the report', async () => {
      for (const text of [command, file]) {
        const item = chimera.getByText(text, { exact: true }).first();
        const size = await item.evaluate((el) => ({
          x: el.getBoundingClientRect().x,
          right: el.getBoundingClientRect().right,
          panelRight: el.closest('[data-workbench-view]').getBoundingClientRect().right,
          width: el.clientWidth,
          content: el.scrollWidth,
        }));
        assert(
          size.right <= size.panelRight + 1 && size.content <= size.width + 1,
          `EXPECTED verification text inside the pane; ACTUAL ${JSON.stringify(size)}`,
        );
      }
      await chimera.getByText(command, { exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `chimera-report-${theme}-${width}.png`),
      });
    });
    if (width < 768) {
      await check('Chimera mobile report error recovers to a searchable list', async () => {
        const back = chimera.getByRole('button', { name: 'Back to reports' });
        await back.press('Enter');
        const other = chimera.getByRole('button', { name: /other-review/ });
        await other.press('Enter');
        const error = chimera.getByRole('alert');
        await expect(error).toHaveText(unavailable);
        assert(await error.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await back.press('Enter');
        await expect(other).toBeFocused();
        await expect(chimera.getByText(unavailable, { exact: true })).toBeHidden();
        await page.evaluate((error) => {
          window.fixture.client.emit({ type: 'chimera.report.detail', payload: { error } });
        }, unavailable);
        const search = chimera.getByRole('textbox', { name: /Search reports/ });
        await search.fill('no matching fixture');
        await expect(chimera.getByText('No review reports match your filter.')).toBeVisible();
        await search.clear();
        await expect(row).toBeVisible();
        await expect(chimera.getByText(unavailable, { exact: true })).toBeHidden();
      });
    }

    await page.route('**/api/requirement-intakes', (route) =>
      route.fulfill({ json: { projectId: 'fixture-docs', intakes: [] } }),
    );
    const hub = await openView('sddhub');
    const tabList = hub.getByRole('tablist');
    await check('SDD Hub tabs are visible and follow keyboard focus', async () => {
      const box = await tabList.boundingBox();
      for (const tab of await tabList.getByRole('tab').all()) {
        const tabBox = await tab.boundingBox();
        assert(
          tabBox.x >= box.x && tabBox.x + tabBox.width <= box.x + box.width + 1,
          'EXPECTED all workflow tabs reachable without horizontal scrolling',
        );
      }
      const requirements = tabList.getByRole('tab', { name: 'Requirements' });
      await requirements.focus();
      await page.keyboard.press('End');
      const specs = tabList.getByRole('tab', { name: 'Specifications' });
      await expect(specs).toBeFocused();
      await expect(hub.getByRole('tabpanel', { name: 'Specifications' })).toBeVisible();
      await page.keyboard.press('Home');
      await expect(requirements).toBeFocused();
    });
    await check('SDD specification titles and expanded actions fit', async () => {
      await tabList.getByRole('tab', { name: 'Specifications' }).click();
      const panel = hub.getByRole('tabpanel', { name: 'Specifications' });
      await expect(panel.getByRole('heading', { name: 'Update the quick start' })).toBeVisible();
      const title = panel.getByRole('heading', { name: specTitle });
      const size = await title.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
      }));
      assert(
        size.content <= size.width + 1,
        `EXPECTED title inside the specification card; ACTUAL ${JSON.stringify(size)}`,
      );
      const toggle = panel.getByRole('button', { name: new RegExp(specTitle) });
      await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const actions = panel.getByRole('button', { name: 'Graph', exact: true });
      const button = await actions.boundingBox();
      const bounds = await panel.boundingBox();
      assert(
        button.x + button.width <= bounds.x + bounds.width + 1,
        'EXPECTED Graph action fully reachable inside the panel',
      );
      await actions.scrollIntoViewIfNeeded();
      await expect(actions).toBeInViewport();
      await panel.getByRole('button', { name: 'List', exact: true }).press('Enter');
      await expect(panel.getByText('Review the documentation', { exact: true })).toBeVisible();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `sdd-specs-${theme}-${width}.png`),
      });
    });
  } finally {
    await page.evaluate(() => window.fixture?.restoreReviewTransport?.());
  }
}
