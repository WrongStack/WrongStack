import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const pipeline = 'workspace-documentation-review-'.repeat(5);
const runId = 'docs-run-'.repeat(13);
const pipelineRef = `bundled:${pipeline}`;
const metadata = 'documentReviewMetadata'.repeat(5);
const promptId = 'documentationreviewreference'.repeat(2);
const promptRef = `user:${promptId}`;
const priorText = 'documentationReference'.repeat(14);
const historyError = 'Revision storage is temporarily unavailable.';
const triggerRef = `user:${'documentationreviewreference'.repeat(2)}`;
const schedule = 'documentation-schedule-fixture-'.repeat(8);
const triggerError = 'Trigger status could not be read.';

export async function checkLoom({ page, check, openView, width, theme, output }) {
  const restore = await page.evaluateHandle(
    ({
      pipeline,
      runId,
      pipelineRef,
      metadata,
      promptId,
      promptRef,
      priorText,
      historyError,
      triggerRef,
      schedule,
      triggerError,
    }) => {
      const { client } = window.fixture;
      const send = client.send;
      const when = '2026-11-27T00:00:00Z';
      const run = {
        runId,
        pipelineId: pipeline,
        status: 'success',
        live: false,
        trigger: { kind: 'manual', detail: 'Documentation review' },
        createdAt: when,
        updatedAt: when,
      };
      const snapshot = {
        run,
        graph: { entry: 'read-docs', nodes: [{ id: 'read-docs', type: 'prompt' }], edges: [] },
        events: [{ seq: 1, at: when, type: 'node.started', node: 'read-docs', attempt: 1 }],
        truncated: false,
      };
      let historyRequests = 0;
      let triggerRequests = 0;
      client.send = (message) => {
        if (message.type === 'loom.state.get') {
          queueMicrotask(() =>
            client.emit({
              type: 'loom.state',
              payload: {
                available: true,
                runs: [
                  run,
                  {
                    ...run,
                    runId: 'release-notes',
                    pipelineId: 'release-notes',
                    status: 'failure',
                    trigger: { kind: 'manual' },
                  },
                ],
                library: [
                  {
                    kind: 'pipeline',
                    tier: 'bundled',
                    ref: pipelineRef,
                    id: pipeline,
                    title: 'Documentation review',
                  },
                  {
                    kind: 'prompt',
                    tier: 'user',
                    id: promptId,
                    ref: promptRef,
                    title: 'Documentation prompt',
                  },
                ],
                approvals: [],
              },
            }),
          );
        } else if (message.type === 'loom.run.get' && message.payload.runId === runId) {
          queueMicrotask(() => client.emit({ type: 'loom.run.snapshot', payload: snapshot }));
        } else if (message.type === 'loom.pipeline.get' && message.payload.ref === pipelineRef) {
          queueMicrotask(() =>
            client.emit({
              type: 'loom.pipeline',
              payload: {
                ref: pipelineRef,
                graph: snapshot.graph,
                issues: [],
                inputs: [
                  {
                    name: metadata,
                    type: 'object',
                    required: true,
                    description: 'Metadata for the documentation review.',
                  },
                  { name: 'documentCount', type: 'integer', required: false },
                ],
              },
            }),
          );
        } else if (message.type === 'loom.item.get' && message.payload.ref === promptRef) {
          queueMicrotask(() =>
            client.emit({
              type: 'loom.item',
              payload: {
                token: message.payload.token,
                kind: 'prompt',
                tier: 'user',
                id: promptId,
                ref: promptRef,
                text: 'Review the documentation links.',
                hash: 'a'.repeat(40),
                editable: true,
              },
            }),
          );
        } else if (message.type === 'loom.item.history' && message.payload.id === promptId) {
          historyRequests++;
          const token = message.payload.token;
          queueMicrotask(() =>
            client.emit(
              historyRequests === 1
                ? { type: 'loom.error', payload: { token, message: historyError } }
                : {
                    type: 'loom.history',
                    payload: {
                      token,
                      kind: 'prompt',
                      tier: 'user',
                      id: promptId,
                      revisions: [{ hash: 'b'.repeat(40), savedAt: when, text: priorText }],
                    },
                  },
            ),
          );
        } else if (message.type === 'loom.triggers.get') {
          triggerRequests++;
          const token = message.payload.token;
          queueMicrotask(() =>
            client.emit(
              triggerRequests === 1
                ? { type: 'loom.error', payload: { token, message: triggerError } }
                : {
                    type: 'loom.triggers',
                    payload: {
                      token,
                      serve: { running: false },
                      pipelines: [
                        {
                          ref: triggerRef,
                          triggers: [
                            {
                              index: 0,
                              kind: 'cron',
                              summary: schedule,
                              armed: true,
                              stale: false,
                              next: when,
                            },
                          ],
                        },
                      ],
                    },
                  },
            ),
          );
        } else {
          return send.call(client, message);
        }
        return true;
      };
      return () => {
        client.send = send;
      };
    },
    {
      pipeline,
      runId,
      pipelineRef,
      metadata,
      promptId,
      promptRef,
      priorText,
      historyError,
      triggerRef,
      schedule,
      triggerError,
    },
  );
  try {
    const loom = await openView('loom');
    await check(
      'Loom runs use a readable detail panel and preserve the filtered list',
      async () => {
        const filter = loom.getByRole('textbox', { name: 'Filter runs' });
        const status = loom.getByRole('combobox', { name: 'Status filter' });
        await expect(loom.getByRole('button', { name: /release-notes/ })).toBeVisible();
        await status.selectOption('success');
        await expect(loom.getByRole('button', { name: /release-notes/ })).toHaveCount(0);
        await filter.fill('documentation');
        const row = loom.getByRole('button', { name: new RegExp(pipeline) });
        await expect(row).toBeVisible();
        await row.press('Enter');
        const detail = loom.getByTestId('loom-run-view');
        await expect(detail).toBeVisible();
        const bounds = await detail.boundingBox();
        if (width < 640)
          assert(bounds && bounds.width >= width - 32, 'Run details use the narrow viewport');
        const id = detail.getByText(runId, { exact: true });
        const size = await id.evaluate((el) => ({
          width: el.clientWidth,
          content: el.scrollWidth,
        }));
        assert(size.content <= size.width + 1, 'Run identifier wraps without clipping');
        await page.screenshot({
          animations: 'disabled',
          path: path.join(output, `loom-run-detail-${theme}-${width}.png`),
        });
        const back = loom.getByRole('button', { name: 'Back', exact: true });
        if (width < 640) await expect(back).toBeVisible();
        if (await back.isVisible()) {
          await expect(back).toBeFocused();
          await back.press('Enter');
          await expect(row).toBeFocused();
          await expect(filter).toHaveValue('documentation');
          await expect(status).toHaveValue('success');
        }
      },
    );
    await check('Loom tabs follow arrow keys and label the active panel', async () => {
      const runs = loom.getByRole('tab', { name: 'Runs', exact: true });
      const pipelines = loom.getByRole('tab', { name: 'Pipelines', exact: true });
      const approvals = loom.getByRole('tab', { name: 'Approvals', exact: true });
      const listBox = await loom.getByRole('tablist').boundingBox();
      const lastBox = await approvals.boundingBox();
      assert(
        listBox && lastBox && lastBox.x + lastBox.width <= listBox.x + listBox.width,
        'The last tab fits without horizontal scrolling',
      );
      await runs.focus();
      await page.keyboard.press('ArrowRight');
      await expect(pipelines).toBeFocused();
      await expect(pipelines).toHaveAttribute('aria-selected', 'true');
      await expect(loom.getByRole('tabpanel', { name: 'Pipelines' })).toBeVisible();
      await page.keyboard.press('ArrowLeft');
      await expect(runs).toBeFocused();
      await expect(loom.getByRole('tabpanel', { name: 'Runs' })).toBeVisible();
      await page.keyboard.press('End');
      await expect(approvals).toBeFocused();
      await expect(approvals).toBeInViewport();
      await page.keyboard.press('Home');
      await expect(runs).toBeFocused();
    });
    await loom.getByRole('tab', { name: 'Pipelines', exact: true }).click();
    await loom.getByRole('button', { name: /Documentation review/ }).press('Enter');
    const pane = loom.getByTestId('loom-pipeline');
    const field = pane.getByRole('textbox', { name: new RegExp(metadata) });
    await check('Loom pipeline title and input labels fit the detail pane', async () => {
      const heading = pane.getByRole('heading', { name: pipelineRef, exact: true });
      await expect(heading).toBeVisible();
      const bounds = await pane.boundingBox();
      const titleBox = await heading.boundingBox();
      assert(
        bounds && titleBox && titleBox.x + titleBox.width <= bounds.x + bounds.width + 1,
        'Pipeline title fits without horizontal scrolling',
      );
      await field.scrollIntoViewIfNeeded();
      await expect(field).toBeInViewport();
      const label = pane.getByText(metadata, { exact: false }).filter({ hasText: 'object' });
      const size = await label.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
      }));
      assert(size.content <= size.width + 1, 'Long input name wraps inside the form');
    });
    await check(
      'Loom pipeline explains invalid structured and numeric inputs before Run',
      async () => {
        const run = pane.getByRole('button', { name: 'Run', exact: true });
        await expect(run).toBeDisabled();
        await field.fill('{');
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(pane.getByText('Enter a valid object value.', { exact: true })).toBeVisible();
        await expect(run).toBeDisabled();
        await field.fill('[]');
        await expect(run).toBeDisabled();
        await field.fill('{"topic":"docs"}');
        await expect(run).toBeEnabled();
        const count = pane.getByRole('textbox', { name: /documentCount/ });
        await count.fill('2.5');
        await expect(count).toHaveAttribute('aria-invalid', 'true');
        await expect(run).toBeDisabled();
        await page.screenshot({
          animations: 'disabled',
          path: path.join(output, `loom-pipeline-form-${theme}-${width}.png`),
        });
        await count.fill('0');
        await expect(run).toBeEnabled();
      },
    );
    const back = loom.getByRole('button', { name: 'Back', exact: true });
    if (await back.isVisible()) await back.press('Enter');
    await loom.getByPlaceholder('new-pipeline-id').fill('documentation-draft');
    await loom.getByRole('button', { name: 'New', exact: true }).press('Enter');
    const editor = loom.getByTestId('loom-editor');
    await expect(editor).toBeVisible();
    if (await back.isVisible()) await expect(back).toBeFocused();
    const graph = editor.getByRole('tab', { name: 'Graph', exact: true });
    const yaml = editor.getByRole('tab', { name: 'YAML', exact: true });
    await check('Loom editor Graph and YAML support keyboard tab navigation', async () => {
      await graph.focus();
      await expect(graph).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(yaml).toBeFocused();
      await expect(yaml).toHaveAttribute('aria-selected', 'true');
      await expect(editor.getByRole('tabpanel', { name: 'YAML', exact: true })).toBeVisible();
      await page.keyboard.press('ArrowLeft');
      await expect(graph).toBeFocused();
    });
    await check('Loom editor settings are reachable without losing the draft', async () => {
      const settings = editor.getByRole('complementary', { name: 'Settings', exact: true });
      if (width < 640) {
        await editor.getByRole('button', { name: 'Settings', exact: true }).press('Enter');
        await expect(settings).toBeFocused();
        await expect(
          settings.getByRole('heading', { name: 'Pipeline', exact: true }),
        ).toBeInViewport();
      }
      const id = settings.getByRole('textbox', { name: 'Id', exact: true });
      await expect(id).toHaveValue('documentation-draft');
      await id.fill('documentation-revision');
      await id.press('Tab');
      await yaml.press('Enter');
      await graph.press('Enter');
      await expect(id).toHaveValue('documentation-revision');
      await settings.scrollIntoViewIfNeeded();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `loom-editor-settings-${theme}-${width}.png`),
      });
    });
    if (await back.isVisible()) await back.press('Enter');
    await loom.getByRole('tab', { name: 'Library', exact: true }).click();
    const library = loom.getByTestId('loom-library');
    await library.getByRole('button', { name: 'Prompts', exact: true }).click();
    const search = library.getByRole('textbox', { name: 'Search title, id or tag' });
    await search.fill('documentation');
    const item = library.getByRole('button', { name: /Documentation prompt/ });
    await item.press('Enter');
    const detail = loom.getByTestId('loom-item');
    await check('Loom library detail fits long item references', async () => {
      const heading = detail.getByRole('heading', { name: promptRef, exact: true });
      await expect(heading).toBeVisible();
      const size = await heading.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
      }));
      const container = await detail.boundingBox();
      const title = await heading.boundingBox();
      assert(
        container &&
          title &&
          title.x + title.width <= container.x + container.width + 1 &&
          size.content <= size.width + 1,
        'Item reference fits without clipping',
      );
    });
    await check(
      'Loom library history focuses revisions, reports failures and retries',
      async () => {
        await detail.getByRole('button', { name: 'History', exact: true }).press('Enter');
        const revisions = detail.getByRole('complementary', { name: 'Revisions' });
        const heading = revisions.getByRole('heading', { name: 'Revisions' });
        await expect(heading).toBeFocused();
        await expect(revisions.getByRole('alert')).toHaveText(historyError);
        await revisions.getByRole('button', { name: 'Retry', exact: true }).press('Enter');
        await expect(heading).toBeFocused();
        await expect(revisions.getByRole('alert')).toHaveCount(0);
        const revision = revisions.getByRole('button', { name: /^bbbbbbbb/ });
        await revision.press('Enter');
        await expect(revision).toHaveAttribute('aria-pressed', 'true');
        const line = revisions.getByText(priorText, { exact: false });
        const size = await line.evaluate((el) => ({
          width: el.clientWidth,
          content: el.scrollWidth,
        }));
        assert(size.content <= size.width + 1, 'Revision diff wraps long lines');
        await line.scrollIntoViewIfNeeded();
        await page.screenshot({
          animations: 'disabled',
          path: path.join(output, `loom-library-history-${theme}-${width}.png`),
        });
        if (await back.isVisible()) {
          await back.press('Enter');
          await expect(item).toBeFocused();
          await expect(search).toHaveValue('documentation');
        }
      },
    );
    if (await back.isVisible()) await back.press('Enter');
    await loom.getByRole('tab', { name: 'Triggers', exact: true }).click();
    const triggers = loom.getByTestId('loom-triggers');
    await check(
      'Loom Triggers reports a failed read without claiming the service stopped',
      async () => {
        await expect(
          triggers.getByText('wstack loom serve is not running', { exact: true }),
        ).toHaveCount(0);
        await expect(triggers.getByRole('alert')).toHaveText(triggerError);
        await expect(
          triggers.getByRole('button', { name: 'Start serve', exact: true }),
        ).toHaveCount(0);
      },
    );
    await check('Loom Triggers refreshes and fits long schedule details', async () => {
      const refresh = triggers.getByRole('button', { name: 'Refresh', exact: true });
      await refresh.press('Enter');
      await expect(triggers.getByRole('alert')).toHaveCount(0);
      await expect(
        triggers.getByText('wstack loom serve is not running', { exact: true }),
      ).toBeVisible();
      const summary = triggers.getByText(schedule, { exact: true });
      await expect(summary).toBeVisible();
      const size = await summary.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
      }));
      const box = await summary.boundingBox();
      assert(
        box && box.x >= 0 && box.x + box.width <= width + 1 && size.content <= size.width + 1,
        'Schedule details fit without horizontal scrolling',
      );
      await expect(triggers.getByText(/^next /)).toBeVisible();
      await summary.scrollIntoViewIfNeeded();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `loom-triggers-${theme}-${width}.png`),
      });
    });
  } finally {
    await restore.evaluate((reset) => reset());
    await restore.dispose();
  }
}
