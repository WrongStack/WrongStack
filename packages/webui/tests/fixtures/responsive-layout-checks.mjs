import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';
import { checkChangesLayout } from './changes-layout-checks.mjs';
import { checkDeadCode } from './dead-code-layout-checks.mjs';
import { checkDebugDashboard } from './debug-dashboard-layout-checks.mjs';
import { checkDesignGallery } from './design-gallery-layout-checks.mjs';
import { checkLoom } from './loom-layout-checks.mjs';
import { checkProjectTools } from './project-tools-layout-checks.mjs';
import { checkPromptJournal } from './prompt-journal-layout-checks.mjs';
import { checkRecordViews } from './records-layout-checks.mjs';
import { checkRefreshDiagnostics } from './refresh-diagnostics-layout-checks.mjs';
import { checkRemainingWorkbench } from './remaining-workbench-checks.mjs';
import { checkRepositoryHistory } from './repository-history-layout-checks.mjs';
import { checkReviewAndSpecs } from './review-specs-layout-checks.mjs';
import { checkSkillDetail } from './skill-detail-layout-checks.mjs';
import { checkSessionStory } from './story-layout-checks.mjs';

/** Real layouts at short viewport heights; document width alone misses clipped children. */
export async function checkResponsiveLayout(browser, base, output, errors) {
  const failures = [];
  const results = [];
  const widths = process.env.WEBUI_VISUAL_RESPONSIVE_WIDTHS?.split(',').map(Number) ?? [
    1440, 768, 390, 320,
  ];
  for (const theme of ['dark', 'light']) {
    for (const width of widths) {
      const page = await browser.newPage({
        viewport: { width, height: 720 },
        colorScheme: theme,
        hasTouch: width < 640,
      });
      page.on('pageerror', (error) => errors.push(error.message));
      const check = async (name, run) => {
        try {
          await run();
          results.push({ theme, width, name, result: 'PASS' });
        } catch (error) {
          failures.push(`${theme}/${width}/${name}: ${error.message}`);
        }
      };
      const openView = async (view) => {
        await page.evaluate((next) => window.fixture.ui.getState().setCurrentView(next), view);
        const surface = page.locator(`[data-workbench-view="${view}"]`);
        await expect(surface).toBeVisible();
        await expect(surface.locator('.ws-loading-art')).toHaveCount(0, { timeout: 15000 });
        await page.evaluate(() => document.fonts.ready);
        return surface;
      };
      try {
        await page.goto(`${base}?theme=${theme}&views=1&composer=1`);
        await expect(page.locator('.ws-welcome h2')).toBeVisible();
        for (const view of [
          'provider-test',
          'context',
          'chronicle',
          'project-kit',
          'techstack',
          'session-story',
        ]) {
          const surface = await openView(view);
          await check(`${view} header`, async () => {
            const header = surface.locator('.ws-page-header').first();
            const overflow = await header.evaluate((el) => ({
              width: el.clientWidth,
              content: el.scrollWidth,
            }));
            assert(
              overflow.content <= overflow.width + 1,
              `EXPECTED header content to fit; ACTUAL ${JSON.stringify(overflow)}`,
            );
            const title = header.locator('h1').first();
            const size = await title.evaluate((el) => ({
              width: el.clientWidth,
              content: el.scrollWidth,
            }));
            assert(
              size.content <= size.width + 1,
              `EXPECTED readable title; ACTUAL ${JSON.stringify(size)}`,
            );
            const group = await title.evaluate((el) => ({
              width: el.parentElement.clientWidth,
              content: el.parentElement.scrollWidth,
            }));
            assert(
              group.content <= group.width + 1,
              `EXPECTED title and badges to fit; ACTUAL ${JSON.stringify(group)}`,
            );
            const titleBox = await title.boundingBox();
            const headerBox = await header.boundingBox();
            assert(
              titleBox.y >= headerBox.y &&
                titleBox.y + titleBox.height <= headerBox.y + headerBox.height + 1,
              'EXPECTED title inside header height; ACTUAL header content covered by the next section',
            );
            for (const button of await header.locator('button').all()) {
              const box = await button.boundingBox();
              if (!box) continue;
              assert(
                box.y >= headerBox.y && box.y + box.height <= headerBox.y + headerBox.height + 1,
                'EXPECTED actions inside header height; ACTUAL actions covered by the next section',
              );
              const overlaps =
                box.x < titleBox.x + titleBox.width &&
                box.x + box.width > titleBox.x &&
                box.y < titleBox.y + titleBox.height &&
                box.y + box.height > titleBox.y;
              assert(
                !overlaps,
                'EXPECTED page title clear of action buttons; ACTUAL overlapping controls',
              );
            }
          });
          if (view === 'context') {
            await check('context pressure scale', async () => {
              for (const card of await surface.locator('.ws-panel').all()) {
                const size = await card.evaluate((el) => ({
                  width: el.clientWidth,
                  content: el.scrollWidth,
                }));
                assert(
                  size.content <= size.width + 1,
                  `EXPECTED context scale inside card; ACTUAL ${JSON.stringify(size)}`,
                );
              }
            });
          }
          if (view === 'provider-test') {
            await check('topbar view label', async () => {
              const bar = page.locator('.ws-topbar:visible');
              const label = bar.getByText('Provider Test', { exact: true });
              const labelBox = await label.boundingBox();
              const officeBox = await bar.getByTestId('topbar-office-map').boundingBox();
              if (width >= 480 && width < 768)
                assert(
                  labelBox.x + labelBox.width < officeBox.x,
                  'EXPECTED view label before actions; ACTUAL overlapping label',
                );
            });
            const providerId = 'workspaceartifactregistry'.repeat(4);
            const modelId = 'artifactreasoningmodel'.repeat(4);
            const credential = 'integrationcredential'.repeat(4);
            await page.evaluate(
              ({ providerId, credential }) => {
                window.fixture.client.emit({
                  type: 'providers.saved',
                  payload: {
                    providers: [
                      { id: 'control-account', family: 'openai', apiKeys: [] },
                      {
                        id: providerId,
                        family: 'openai',
                        apiKeys: [{ label: credential, maskedKey: '••••abcd', isActive: true }],
                      },
                    ],
                  },
                });
              },
              { providerId, credential },
            );
            const account = surface.getByRole('button', { name: new RegExp(providerId) });
            await check('provider test account names fit', async () => {
              const control = await surface
                .getByRole('button', { name: 'control-account' })
                .boundingBox();
              const bounds = await surface.boundingBox();
              const size = await account.evaluate((el) => ({
                right: el.getBoundingClientRect().right,
                width: el.clientWidth,
                content: el.scrollWidth,
              }));
              assert(control.x >= bounds.x, 'EXPECTED ordinary account inside the wizard');
              assert(
                size.right <= bounds.x + bounds.width + 1 && size.content <= size.width + 1,
                `EXPECTED long account and credential inside card; ACTUAL ${JSON.stringify(size)}`,
              );
            });
            await check('provider test model filter and selection', async () => {
              await account.focus();
              await page.keyboard.press('Enter');
              await surface.getByRole('button', { name: 'Next', exact: true }).click();
              await expect(surface.getByRole('heading', { name: 'Choose models' })).toBeVisible();
              await page.evaluate(
                ({ providerId, modelId }) => {
                  window.fixture.client.emit({
                    type: 'provider.models',
                    payload: {
                      provider: providerId,
                      models: [
                        { id: 'control-model', name: 'Control model', capabilities: [] },
                        {
                          id: modelId,
                          name: 'Artifact model',
                          contextWindow: 128000,
                          maxOutput: 8000,
                          capabilities: [],
                        },
                      ],
                    },
                  });
                },
                { providerId, modelId },
              );
              const model = surface.getByRole('checkbox', { name: new RegExp(modelId) });
              const label = model.locator('..');
              const size = await label.evaluate((el) => ({
                width: el.clientWidth,
                content: el.scrollWidth,
              }));
              assert(
                size.content <= size.width + 1,
                `EXPECTED model ID and limits inside row; ACTUAL ${JSON.stringify(size)}`,
              );
              await expect(surface.getByRole('checkbox', { name: /control-model/ })).toBeChecked();
              const filter = surface.getByRole('textbox', { name: 'Filter models…' });
              await filter.fill('artifactreasoningmodel');
              await expect(surface.getByRole('checkbox')).toHaveCount(1);
              await expect(label).toContainText('ctx 128K');
              await expect(label).toContainText('out 8K');
              await model.uncheck();
              await expect(model).not.toBeChecked();
              await expect(surface.getByRole('button', { name: 'Test 1 model(s)' })).toBeEnabled();
              await page.screenshot({
                animations: 'disabled',
                path: path.join(output, `provider-test-models-${theme}-${width}.png`),
              });
              await surface.getByRole('button', { name: 'Back', exact: true }).click();
              await expect(account).toHaveAttribute('aria-pressed', 'true');
            });
            await check('provider test results summary and table reachability', async () => {
              await account.focus();
              await page.keyboard.press('Enter');
              await surface.getByRole('button', { name: 'Next', exact: true }).click();
              await expect(surface.getByRole('heading', { name: 'Choose models' })).toBeVisible();
              await page.evaluate(
                ({ providerId, modelId }) => {
                  window.fixture.client.emit({
                    type: 'provider.models',
                    payload: {
                      provider: providerId,
                      models: [{ id: modelId, name: 'Artifact model', capabilities: [] }],
                    },
                  });
                },
                { providerId, modelId },
              );
              await surface.getByRole('button', { name: 'Test 1 model(s)' }).click();
              const request = await page.evaluate(
                () =>
                  window.fixture.sent.findLast(({ type }) => type === 'provider.test.run')?.payload,
              );
              assert.equal(request?.providerId, providerId);
              assert.deepEqual(request.modelIds, [modelId]);
              await page.evaluate(
                ({ requestId, providerId, modelId }) => {
                  window.fixture.client.emit({
                    type: 'provider.test.result',
                    payload: {
                      requestId,
                      providerId,
                      modelId,
                      status: 'passed',
                      diagnosis: 'ok',
                      latencyMs: 42,
                    },
                  });
                  window.fixture.client.emit({
                    type: 'provider.test.complete',
                    payload: { requestId },
                  });
                },
                { requestId: request.requestId, providerId, modelId },
              );
              const summary = surface.getByText(`${providerId} · 1/1 completed`, { exact: true });
              const size = await summary.evaluate((el) => ({
                width: el.closest('section').clientWidth,
                content: el.closest('section').scrollWidth,
              }));
              assert(
                size.content <= size.width + 1,
                `EXPECTED results summary and controls inside wizard; ACTUAL ${JSON.stringify(size)}`,
              );
              const table = surface.getByRole('region', { name: 'Test results' });
              const modelCell = table.getByRole('cell', { name: modelId, exact: true });
              await expect(modelCell).toBeVisible();
              await expect(surface.locator('[aria-current="step"]')).toHaveText('3. Results');
              if (width < 768) {
                const completed = await surface
                  .getByText('Completed', { exact: true })
                  .boundingBox();
                const failed = await surface.getByText('Failed', { exact: true }).boundingBox();
                assert(
                  completed.y === failed.y,
                  'EXPECTED result counts in a single row on mobile',
                );
                const cell = await modelCell.boundingBox();
                const scroller = await table.boundingBox();
                assert(
                  cell.width <= scroller.width + 1,
                  'EXPECTED full model identifier readable on mobile',
                );
                await table.focus();
                await page.keyboard.press('ArrowRight');
                await expect.poll(() => table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
                await table.evaluate((el) => {
                  el.scrollLeft = 0;
                });
              }
              await page.screenshot({
                animations: 'disabled',
                path: path.join(output, `provider-test-results-${theme}-${width}.png`),
              });
            });
          }
          if (view === 'chronicle') {
            await check('Chronicle table scroll', async () => {
              const resource = surface.getByText('Resource', { exact: true });
              const reachable = await resource.evaluate((el) => {
                for (let parent = el.parentElement; parent; parent = parent.parentElement) {
                  if (getComputedStyle(parent).overflowX === 'auto') {
                    parent.scrollLeft = parent.scrollWidth;
                    const child = el.getBoundingClientRect();
                    const outer = parent.getBoundingClientRect();
                    return child.right <= outer.right + 1 && child.left >= outer.left;
                  }
                }
                return false;
              });
              assert(
                reachable,
                'EXPECTED all event columns reachable in the table scroller; ACTUAL clipped header',
              );
            });
          }
          await page.screenshot({
            animations: 'disabled',
            path: path.join(output, `responsive-${view}-${theme}-${width}.png`),
          });
        }
        const subject = `Workspace review ${'ReleaseEvidence_'.repeat(12)}`;
        await page.evaluate(
          ({ subject, body }) => {
            window.fixture.ui.getState().setSelectedMailMessage({
              id: 'responsive-mail',
              from: 'Review agent',
              to: '*',
              type: 'broadcast',
              subject,
              body,
              priority: 'normal',
              timestamp: '2026-10-29T12:00:00Z',
            });
          },
          {
            subject,
            body: `See the evidence at https://example.test/artifacts/${'workspacecache'.repeat(22)}`,
          },
        );
        const mailbox = await openView('mailbox');
        await check('mailbox subject and message body reflow', async () => {
          const heading = mailbox.getByRole('heading', { name: subject, exact: true });
          const measured = await heading.evaluate((el) => ({
            height: el.getBoundingClientRect().height,
            lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
          }));
          if (width < 768)
            assert(
              measured.height > measured.lineHeight,
              'Long mail subjects must have room for a second line',
            );
          const article = mailbox.getByRole('article', { name: subject });
          assert(
            await article.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            'Mail body text must not require horizontal scrolling',
          );
          if (width < 640) {
            const reply = mailbox.getByRole('button', { name: 'Reply', exact: true });
            const box = await reply.boundingBox();
            assert(box.width >= 44 && box.height >= 44, 'Reply needs a 44px touch target');
          }
          await mailbox.screenshot({
            animations: 'disabled',
            path: path.join(output, `responsive-mailbox-${theme}-${width}.png`),
          });
        });
        const accountName = 'workspace-production-quota-account-'.repeat(4);
        const quotaWindow = 'workspace-weekly-configured-token-window-'.repeat(3);
        await page.evaluate(
          ({ accountName, quotaWindow }) => {
            window.fixture.quota.getState().apply([
              {
                providerId: 'omniroute',
                meterId: 'omniroute:openai:visual',
                via: 'omniroute',
                meterLabel: accountName,
                planLabel: 'Managed workspace plan',
                capturedAt: Date.now(),
                windows: [
                  {
                    id: 'custom',
                    label: quotaWindow,
                    usedPercent: 92,
                    resetsAt: Math.floor(Date.now() / 1000) + 3600,
                  },
                ],
              },
              {
                providerId: 'wrongforge',
                meterId: 'healthy',
                capturedAt: Date.now(),
                windows: [{ id: 'short', label: 'Weekly', usedPercent: 15 }],
              },
            ]);
          },
          { accountName, quotaWindow },
        );
        const quota = await openView('provider-quota');
        await check('quota account and window names remain readable', async () => {
          assert(
            await quota.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            'Quota cards must not overflow the page',
          );
          const account = quota
            .getByRole('region', { name: 'OmniRoute pool' })
            .getByText(accountName, { exact: true });
          const window = quota.getByText(quotaWindow, { exact: true });
          for (const label of [account, window]) {
            const size = await label.evaluate((el) => ({
              width: el.clientWidth,
              content: el.scrollWidth,
              height: el.clientHeight,
              line: Number.parseFloat(getComputedStyle(el).lineHeight),
            }));
            assert(
              size.content <= size.width + 1 && size.height > size.line,
              `Long quota labels need more than one line: ${JSON.stringify(size)}`,
            );
          }
          const search = quota.getByRole('searchbox', {
            name: 'Filter by provider, account or plan',
          });
          const attention = quota.getByRole('button', { name: 'Near limit only' });
          if (width < 640) {
            for (const field of [search, attention])
              assert(
                (await field.boundingBox()).height >= 44,
                'Quota filters need 44px touch targets',
              );
          }
          await attention.click();
          await expect(attention).toHaveAttribute('aria-pressed', 'true');
          await expect(quota.getByRole('progressbar', { name: 'Weekly', exact: true })).toHaveCount(
            0,
          );
          await expect(quota.getByRole('progressbar', { name: quotaWindow })).toHaveAttribute(
            'aria-valuenow',
            '92',
          );
          await search.fill('Managed workspace plan');
          await expect(account).toBeVisible();
          await account.scrollIntoViewIfNeeded();
          await page.screenshot({
            animations: 'disabled',
            path: path.join(output, `responsive-quota-${theme}-${width}.png`),
          });
        });
        const analytics = await openView('analytics');
        await expect(analytics.locator('.ws-metric')).toHaveCount(6);
        await check('analytics card labels', async () => {
          for (const card of await analytics.locator('.ws-metric').all()) {
            const size = await card.evaluate((el) => ({
              width: el.clientWidth,
              content: el.scrollWidth,
            }));
            assert(
              size.content <= size.width + 1,
              `EXPECTED metric labels inside card; ACTUAL ${JSON.stringify(size)}`,
            );
          }
        });
        const setup = await openView('setup');
        await check('provider card headings', async () => {
          const overflow = await setup.locator('h3').evaluateAll((titles) =>
            titles
              .map((title) => title.parentElement)
              .filter((el) => el.scrollWidth > el.clientWidth + 1)
              .map((el) => el.textContent),
          );
          assert.deepEqual(overflow, [], 'EXPECTED provider title and badges to wrap');
        });
        const codemap = await openView('codemap');
        await check('Code Atlas controls', async () => {
          for (const selector of ['.ws-code-toolbar', '.ws-code-live-controls']) {
            const size = await codemap
              .locator(selector)
              .evaluate((el) => ({ width: el.clientWidth, content: el.scrollWidth }));
            assert(
              size.content <= size.width + 1,
              `EXPECTED ${selector} controls to fit; ACTUAL ${JSON.stringify(size)}`,
            );
          }
        });
        const jobName = 'DocumentationBuildForWorkspaceArtifactRegistry'.repeat(2);
        const job = {
          id: 'visual-docs-job',
          name: jobName,
          projectRoot: '/visual-fixture',
          image: 'docs-fixture',
          prompt: 'Build the sample documentation.',
          envNames: [],
          enabled: true,
          yolo: false,
          createdAt: 1,
          nextRunAt: null,
          timeoutMs: 600_000,
          maxIterations: 40,
        };
        const stateRoute = '**/api/automation/state*';
        await page.route(stateRoute, (route) =>
          route.fulfill({
            json: {
              jobs: [{ ...job, id: 'visual-control-job', name: 'Documentation build' }, job],
              runs: [],
              workerOnline: true,
            },
          }),
        );
        const automation = await openView('automation');
        await check('automation job names fit and Edit reaches the editor', async () => {
          const workspace = automation.getByRole('region', { name: 'Automations' });
          await expect(
            workspace.getByRole('heading', { name: 'Documentation build', exact: true }),
          ).toBeVisible();
          const name = workspace.getByRole('heading', { name: jobName, exact: true });
          const size = await name.evaluate((el) => ({
            right: el.closest('article').getBoundingClientRect().right,
            boundary: el.closest('.automation-workspace').getBoundingClientRect().right,
            textWidth: el.scrollWidth,
            width: el.clientWidth,
          }));
          assert(
            size.right <= size.boundary + 1 && size.textWidth <= size.width + 1,
            `EXPECTED saved job name inside the card and workspace; ACTUAL ${JSON.stringify(size)}`,
          );
          const card = name.locator('..');
          await card.getByRole('button', { name: 'Edit', exact: true }).press('Enter');
          const field = workspace.getByRole('textbox', { name: 'Name', exact: true });
          await expect(field).toHaveValue(jobName);
          await expect(field).toBeFocused({ timeout: 1000 });
          const editHeading = workspace.getByRole('heading', { name: 'Edit job', exact: true });
          await expect(editHeading).toBeInViewport();
          await page.screenshot({
            animations: 'disabled',
            path: path.join(output, `automation-editor-${theme}-${width}.png`),
          });
        });
        if (width < 640) {
          await page.setViewportSize({ width, height: 470 });
          try {
            const goal = await openView('goal');
            await check('goal launch can scroll in a short viewport', async () => {
              await expect(goal.getByRole('heading', { name: 'Start a Phase Plan' })).toBeVisible();
              await expect(goal.getByRole('textbox', { name: 'Goal', exact: true })).toBeVisible();
              const heading = await goal
                .getByRole('heading', { name: 'Goal', exact: true })
                .boundingBox();
              const close = await goal
                .getByRole('button', { name: 'Close', exact: true })
                .boundingBox();
              assert(
                heading.y < close.y + close.height && heading.y + heading.height > close.y,
                'EXPECTED Goal heading and Close on the same row',
              );
              const submit = goal.getByRole('button', { name: 'Start Goal' });
              const frame = await goal.boundingBox();
              await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height - 18);
              await page.mouse.wheel(0, 900);
              await expect
                .poll(
                  async () => {
                    const button = await submit.boundingBox();
                    return (
                      button.y >= frame.y && button.y + button.height <= frame.y + frame.height
                    );
                  },
                  { timeout: 1700 },
                )
                .toBe(true);
              await expect(submit).toBeDisabled();
              await page.screenshot({
                animations: 'disabled',
                path: path.join(output, `goal-launch-short-${theme}-${width}.png`),
              });
            });
          } finally {
            await page.setViewportSize({ width, height: 720 });
          }
        }
        await page.unroute(stateRoute);
        await checkRecordViews({ page, check, openView, output, theme, width });
        await checkReviewAndSpecs({ page, check, openView, output, theme, width });
        await checkSessionStory({ page, check, openView, output, theme, width });
        await checkPromptJournal({ page, check, openView, width, theme, output });
        await checkDesignGallery({ page, check, openView, width, theme, output });
        await checkRepositoryHistory({ page, check, openView, width, theme, output });
        await checkSkillDetail({ page, check, openView, width, theme, output });
        await checkRefreshDiagnostics({ page, check, openView, width, theme, output });
        await checkDebugDashboard({ page, check, openView, width, theme, output });
        await checkDeadCode({ page, check, openView, width, theme, output });
        await checkLoom({ page, check, openView, width, theme, output });
        await page.evaluate(() => window.fixture.ui.getState().setCurrentView('chat'));
        if (width < 768) {
          await check('mobile chat header controls stay on one row', async () => {
            const row = page.getByTestId('chat-header-session-tools').locator('..').locator('..');
            const layout = await row.evaluate((el) => ({
              rows: new Set(
                Array.from(el.children).map((child) => {
                  const rect = child.getBoundingClientRect();
                  return Math.round(rect.top + rect.height / 2);
                }),
              ).size,
              width: el.clientWidth,
              content: el.scrollWidth,
            }));
            assert.equal(layout.rows, 1);
            assert(
              layout.content <= layout.width + 1,
              `EXPECTED chat controls to fit; ACTUAL ${JSON.stringify(layout)}`,
            );
          });
        }
        await check('welcome shortcut grid', async () => {
          const shortcuts = page.locator('.ws-welcome-shortcuts:visible button');
          await expect(shortcuts).toHaveCount(4);
          const gridWidth = await page
            .locator('.ws-welcome-shortcuts:visible')
            .evaluate((el) => el.getBoundingClientRect().width);
          const layout = await shortcuts.evaluateAll((nodes) => {
            const boxes = nodes.map((node) => node.getBoundingClientRect());
            return {
              rows: new Set(boxes.map((box) => Math.round(box.top))).size,
              columns: boxes.filter((box) => Math.round(box.top) === Math.round(boxes[0].top))
                .length,
              overflowing: nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).length,
            };
          });
          assert.equal(layout.rows, gridWidth <= 680 ? 2 : 1);
          assert.equal(layout.columns, gridWidth <= 680 ? 2 : 4);
          assert.equal(layout.overflowing, 0, 'EXPECTED shortcut labels to fit their cards');
        });
        const input = page.locator('[data-chat-textarea]:visible');
        await expect(input).toBeEnabled();
        for (const height of [720, 420]) {
          await page.setViewportSize({ width, height });
          for (const kind of ['companions', 'subagents']) {
            await check(`${kind} popover at height ${height}`, async () => {
              if (width < 768) {
                await page.getByRole('button', { name: 'Run settings' }).click();
                await expect(page.getByRole('dialog')).toBeVisible();
              }
              const trigger =
                kind === 'companions'
                  ? page.getByTestId('composer-companions-button').filter({ visible: true })
                  : page.getByRole('button', { name: /Subagents:/ }).filter({ visible: true });
              await trigger.click();
              const panel =
                kind === 'companions'
                  ? page.getByTestId('composer-companions-popover')
                  : page
                      .getByText('Subagent models', { exact: true })
                      .locator('..')
                      .locator('..')
                      .locator('..');
              await expect(panel).toBeVisible();
              const box = await panel.boundingBox();
              assert(
                box.x >= 0 &&
                  box.x + box.width <= width + 1 &&
                  box.y >= 0 &&
                  box.y + box.height <= height + 1,
                `EXPECTED ${kind} panel inside viewport; ACTUAL ${JSON.stringify(box)}`,
              );
              assert(
                await panel.evaluate(
                  (el) =>
                    el.scrollHeight <= el.clientHeight + 1 ||
                    getComputedStyle(el).overflowY === 'auto',
                ),
                'EXPECTED overflowing options to scroll',
              );
              const toggle = panel.getByRole(kind === 'companions' ? 'switch' : 'checkbox').first();
              if (kind === 'companions') {
                const previous = await toggle.getAttribute('aria-checked');
                await toggle.click();
                await expect(toggle).toHaveAttribute('aria-checked', String(previous !== 'true'));
                await toggle.click();
                await expect(toggle).toHaveAttribute('aria-checked', previous);
                assert.equal(
                  (await toggle.boundingBox()).height,
                  20,
                  'Companion switches retain their compact track height',
                );
              } else {
                const previous = await toggle.isChecked();
                await toggle.setChecked(!previous);
                await expect(panel).toBeVisible();
                await toggle.setChecked(previous);
              }
              await expect(panel).toBeVisible();
              await page.screenshot({
                animations: 'disabled',
                path: path.join(output, `responsive-${kind}-${theme}-${width}-${height}.png`),
              });
              await page.keyboard.press('Escape');
              await expect(trigger).toBeFocused();
              if (width < 768) {
                await page.keyboard.press('Escape');
                await expect(page.getByRole('dialog')).toHaveCount(0);
              }
            });
            if (width >= 768) await page.keyboard.press('Escape');
          }
        }
        await page.screenshot({
          animations: 'disabled',
          path: path.join(output, `responsive-composer-${theme}-${width}.png`),
        });
        await page.goto(`${base}?theme=${theme}&file-tree=1`);
        await check('file tree search keeps its space and focus', async () => {
          const explorer = page.getByTestId('compact-file-explorer');
          const input = explorer.getByRole('textbox', { name: 'Search files', exact: true });
          await expect(input).toBeVisible();
          const before = await input.boundingBox();
          const explorerBox = await explorer.boundingBox();
          assert(
            before.width >= explorerBox.width * 0.7,
            `Search needs a readable width inside a narrow file pane (${before.width}px of ${explorerBox.width}px)`,
          );
          if (width < 640) {
            await expect(input).toHaveCSS('font-size', '16px');
            for (const name of ['Expand all', 'Collapse', 'Name']) {
              const box = await explorer.getByRole('button', { name, exact: true }).boundingBox();
              assert(box.height >= 44 && box.width >= 44, `${name} needs a 44px touch target`);
            }
          }
          await input.focus();
          assert.equal(
            (await input.boundingBox()).width,
            before.width,
            'Focusing search must not resize the field',
          );
          await input.fill('README');
          await expect(explorer.getByTitle('README.md', { exact: true })).toBeVisible();
          await expect(explorer.getByTitle('src', { exact: true })).toHaveCount(0);
          await explorer.getByRole('button', { name: 'Clear', exact: true }).click();
          await expect(input).toBeFocused();
          await expect(input).toHaveValue('');
          await expect(explorer.getByTitle('src', { exact: true })).toBeVisible();
          await explorer.screenshot({
            animations: 'disabled',
            path: path.join(output, `responsive-file-search-${theme}-${width}.png`),
          });
        });
        await page.setViewportSize({ width, height: 720 });
        await page.goto(`${base}?theme=${theme}&views=1&dense=1&view=kanban`);
        await check('Kanban cards fit while the board scrolls', async () => {
          const board = page.locator('.kanban-scroll-area');
          const titleText = 'Workspace_release_evidence_'.repeat(8);
          const card = board
            .locator('.ws-task-card')
            .filter({ has: page.getByText(titleText, { exact: true }) });
          const heading = card.getByText(titleText, { exact: true });
          await expect(card).toBeVisible();
          const container = await board.boundingBox();
          const column = await board.locator('.ws-kanban-column').first().boundingBox();
          assert(
            column.x >= container.x && column.x + column.width <= container.x + container.width + 1,
            'The first board column must fit inside the viewport',
          );
          const title = await heading.evaluate((el) => ({
            height: el.clientHeight,
            line: Number.parseFloat(getComputedStyle(el).lineHeight),
            width: el.clientWidth,
            content: el.scrollWidth,
          }));
          assert(
            title.height > title.line && title.content <= title.width + 1,
            `Long task names must wrap within the card: ${JSON.stringify(title)}`,
          );
          const move = card.getByRole('combobox');
          if (width < 640)
            assert((await move.boundingBox()).height >= 44, 'Move task needs a 44px touch target');
          await move.selectOption('review');
          assert(
            await page.evaluate(() =>
              window.fixture.sent.some((item) => item.type.includes('move')),
            ),
            'Move task must reach the transport',
          );
          await card.scrollIntoViewIfNeeded();
          await expect(card).toBeInViewport();
          await page.screenshot({
            animations: 'disabled',
            path: path.join(output, `responsive-kanban-${theme}-${width}.png`),
          });
          if (width < 640) {
            assert(
              await board.evaluate((el) => el.scrollWidth > el.clientWidth),
              'Board columns must still scroll horizontally',
            );
            const lastColumn = board.locator('.ws-kanban-column').last();
            await lastColumn.scrollIntoViewIfNeeded();
            await expect(lastColumn).toBeInViewport({ ratio: 0.5 });
          }
        });
        await checkProjectTools({ page, check, openView, width, theme, output });
        await checkChangesLayout({ page, check, base, output, theme, width });
        await checkRemainingWorkbench({ page, check, base, output, theme, width });
      } finally {
        await page.close();
      }
    }
  }
  for (const failure of failures) console.error('PROBLEM CONFIRMED', failure);
  assert.deepEqual(failures, [], 'Responsive layout contracts');
  console.log('FIX VERIFIED: responsive layouts', results.length);
  return results;
}
