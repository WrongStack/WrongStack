import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const long = 'WorkspaceDocumentationArtifact'.repeat(4);
const unavailable = `Workspace unavailable: ${long}`;
const when = '2026-11-27T00:00:00Z';

async function fits(locator) {
  const size = await locator.evaluate((el) => ({ width: el.clientWidth, content: el.scrollWidth }));
  assert(size.content <= size.width + 1, `EXPECTED content to fit; ACTUAL ${JSON.stringify(size)}`);
}

async function seedFleet(page) {
  await page.evaluate((long) => {
    window.fixture.fleet.setState({
      agents: new Map(
        Array.from({ length: 18 }, (_, index) => {
          const id = `visual-review-agent-${index}`;
          return [
            id,
            {
              id,
              name: index === 0 ? long : `Documentation agent ${index}`,
              status: 'running',
              provider: 'fixture',
              model: index === 0 ? long : 'docs-model',
              description: index === 0 ? long : 'Review the quick start.',
              task: index === 0 ? long : 'Review the quick start.',
              currentTool: index === 0 ? long : 'read',
              iteration: 2,
              toolCalls: 7,
              costUsd: 0.02,
              ctxPct: 20,
              ctxTokens: 2000,
              maxContext: 10000,
              extensions: 0,
              startedAt: Date.now() - 60000,
              toolLog: [],
              sparklineBins: [],
            },
          ];
        }),
      ),
    });
  }, long);
}

export async function checkRemainingWorkbench({ page, check, base, output, theme, width }) {
  await page.goto(`${base}?views=1&view=roster&theme=${theme}`);
  const view = (name) => page.locator(`[data-workbench-view="${name}"]`);
  await expect(view('roster')).toBeVisible();
  await seedFleet(page);
  await check(
    'Roster crowded list opens a readable detail and returns keyboard focus',
    async () => {
      const roster = view('roster').locator('.ws-live-fleet');
      await expect(roster.getByRole('button', { name: /Documentation agent 17/ })).toHaveCount(1);
      const row = roster.getByRole('button', { name: new RegExp(long) }).first();
      await row.press('Enter');
      const detail = roster.locator(':scope > div').last();
      await expect(detail.getByText(long, { exact: true }).first()).toBeVisible();
      await fits(detail);
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `roster-dense-${theme}-${width}.png`),
      });
      if (width < 768) {
        const back = detail.getByRole('button', { name: 'Back', exact: true });
        await expect(back).toBeFocused();
        await expect(row).toBeHidden();
        await back.press('Enter');
        await expect(row).toBeFocused();
      } else await expect(row).toHaveAttribute('aria-pressed', 'true');
    },
  );

  await page.evaluate(
    ({ long, when, unavailable }) => {
      const { client } = window.fixture;
      const send = client.send;
      let fail = true;
      const entry = {
        id: 'memory-long',
        revision: 1,
        kind: 'project_fact',
        scope: 'project',
        status: 'active',
        text: long,
        summary: long,
        importance: 0.8,
        confidence: 0.9,
        freshness: 1,
        tags: ['documentation', 'workspace'],
        anchors: [],
        createdAt: when,
        updatedAt: when,
      };
      const entries = [
        entry,
        ...Array.from({ length: 17 }, (_, index) => ({
          ...entry,
          id: `memory-doc-${index}`,
          text: `Reference summary ${index}`,
          summary: `Reference summary ${index}`,
        })),
      ];
      client.send = (message) => {
        const result = send(message);
        if (message.type !== 'memory.sage.listPage') return result;
        const query = String(message.payload.query ?? '').toLowerCase();
        const payload = fail
          ? { error: unavailable }
          : {
              memories: entries.filter((record) => record.text.toLowerCase().includes(query)),
              statusCounts: { active: entries.length },
              stats: {
                total: entries.length,
                edges: 0,
                byStatus: { active: entries.length },
                byKind: { project_fact: entries.length },
              },
            };
        queueMicrotask(() =>
          client.emit({
            type: message.type,
            payload: { ...payload, requestId: message.payload.requestId },
          }),
        );
        return result;
      };
      window.fixture.recoverMemory = () => {
        fail = false;
      };
    },
    { long, when, unavailable },
  );
  await page.evaluate(() => window.fixture.ui.getState().setCurrentView('memory'));
  await check(
    'Memory error fits, retry recovers, and search filters populated results',
    async () => {
      const memory = view('memory');
      const error = memory.getByRole('alert');
      await expect(error).toContainText(unavailable);
      await fits(error);
      await page.evaluate(() => window.fixture.recoverMemory());
      await memory.getByRole('button', { name: 'Retry', exact: true }).click();
      const card = memory.locator('.ws-memory-card');
      await expect(card).toHaveCount(18);
      await fits(card.filter({ hasText: long }));
      const filter = memory.locator('input[aria-label]').first();
      await filter.fill('not-in-this-memory');
      await expect(card).toHaveCount(0);
      await filter.fill(long);
      await expect(card).toHaveCount(1);
      await filter.clear();
      await expect(card).toHaveCount(18);
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `memory-dense-${theme}-${width}.png`),
      });
    },
  );

  let events = 'failure';
  await page.route(
    (url) => url.pathname === '/api/analytics',
    (route) =>
      events === 'failure'
        ? route.fulfill({ status: 503, json: { error: unavailable } })
        : route.fulfill({
            json: {
              events:
                events === 'empty'
                  ? []
                  : [
                      {
                        timestamp: when,
                        event: 'documentation.reviewed',
                        category: 'docs',
                        label: long,
                      },
                    ],
            },
          }),
  );
  await page.evaluate(() => window.fixture.ui.getState().setCurrentView('analytics'));
  await check('Analytics distinguishes failed, empty, and populated event reads', async () => {
    const analytics = view('analytics');
    await expect(analytics.getByRole('alert')).toHaveText('Recent events could not be loaded.');
    events = 'empty';
    await analytics.getByRole('button', { name: 'Retry' }).click();
    await expect(analytics.getByText(/No recent events/)).toBeVisible();
    events = 'full';
    await page.evaluate(() => window.fixture.ui.getState().setCurrentView('chat'));
    await expect(analytics).toHaveCount(0);
    await page.evaluate(() => window.fixture.ui.getState().setCurrentView('analytics'));
    const label = analytics.getByText(long, { exact: true });
    await expect(label).toBeVisible();
    await fits(label);
    await label.scrollIntoViewIfNeeded();
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `analytics-events-${theme}-${width}.png`),
    });
  });

  // The directory, inspector and dock must work regardless of GPU availability.
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind.startsWith('webgl') ? null : getContext.call(this, kind, ...args);
    };
  });
  await page.goto(`${base}?campus-review=1&theme=${theme}`);
  await expect(page.getByRole('tab', { name: /^Campus/ })).toBeVisible();
  await seedFleet(page);
  await check('Campus directory and agent details fit a crowded panel', async () => {
    await page.getByRole('tab', { name: /^Campus/ }).click();
    const campus = page.getByTestId('office-campus');
    for (const tab of await page.getByRole('tablist').locator('strong').all()) await fits(tab);
    const dock = campus.getByRole('navigation', { name: 'Campus directory' });
    await expect(dock).toBeVisible({ timeout: 15000 });
    await expect(campus.getByRole('heading', { name: '3D is not available here' })).toBeVisible();
    await fits(dock);
    await dock.getByRole('button', { name: /^Agents/ }).press('Enter');
    const filter = campus.getByRole('searchbox', { name: 'Filter agents, models, tasks' });
    await filter.fill(long);
    const row = campus.getByRole('button', { name: new RegExp(`^${long}`) });
    await expect(row).toBeVisible();
    await fits(row);
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `campus-directory-${theme}-${width}.png`),
    });
    await row.press('Enter');
    const inspector = campus.getByRole('complementary', { name: long, exact: true });
    await expect(inspector).toBeVisible();
    const pane = await inspector.boundingBox();
    const surface = await campus.boundingBox();
    assert(pane.x >= surface.x && pane.x + pane.width <= surface.x + surface.width + 1);
    await fits(inspector.getByRole('heading', { name: long, exact: true }));
    await inspector.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(inspector).toHaveCount(0);
  });
}
