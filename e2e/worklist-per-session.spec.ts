import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { sidePanel } from './helpers/side-panel';
import { test } from './helpers/standalone-webui';

/**
 * Per-session worklist — the 2nd menu area (Work section: Todos / Plan) must
 * show ONLY the foreground session's data.
 *
 * Regression shape this pins: the worklist routes used to bind every request
 * to the shared root context, so all four tabs rendered one merged list, and
 * PlanPanel/TasksPanel never refetched on tab switch.
 *
 * Each test starts a cold standalone server with two indexed sessions
 * and their persisted task and plan checkpoints.
 */

const X_TODOS = ['Xray todo one', 'Xray todo two'];
const X_PLAN = ['Xray plan step one', 'Xray plan step two'];
const Y_TODOS = ['Yankee todo one'];
const Y_PLAN = ['Yankee plan step one'];

async function seedWorklist(
  root: string,
  sessionId: string,
  todoContents: string[],
  planTitles: string[],
): Promise<void> {
  const files = await fs.readdir(root, { recursive: true });
  const journal = files.find((file) => path.basename(file) === `${sessionId}.jsonl`);
  if (!journal) throw new Error(`Fixture journal missing for ${sessionId}`);
  const sessionsDir = path.dirname(path.join(root, journal));
  const now = new Date().toISOString();
  await fs.mkdir(sessionsDir, { recursive: true });
  await fs.writeFile(
    path.join(sessionsDir, `${sessionId}.todos.json`),
    JSON.stringify({
      version: 1,
      sessionId,
      updatedAt: now,
      todos: todoContents.map((content, index) => ({
        id: `seed-${index + 1}`,
        content,
        status: 'pending',
      })),
    }),
    'utf8',
  );
  await fs.writeFile(
    path.join(sessionsDir, `${sessionId}.plan.json`),
    JSON.stringify({
      version: 1,
      sessionId,
      updatedAt: now,
      items: planTitles.map((title, index) => ({
        id: `plan-seed-${index + 1}`,
        title,
        status: 'open',
        createdAt: now,
        updatedAt: now,
      })),
    }),
    'utf8',
  );
}

/** Tab titles in one atomic DOM read — no count/nth re-resolution race. */
async function tabTitles(page: Page): Promise<string[]> {
  return page
    .getByRole('tablist', { name: 'Open session tabs' })
    .getByRole('tab')
    .evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? ''));
}

/** Session id held by a tab (3rd line of its title tooltip). */
function sessionFromTitle(title: string): string | undefined {
  return title.split('\n')[2]?.trim() || undefined;
}

/** Slot index holding `sessionId` — stable across reorders, unlike fixed indexes. */
async function slotOfSession(page: Page, sessionId: string): Promise<number> {
  const titles = await tabTitles(page);
  const slot = titles.findIndex((t) => sessionFromTitle(t) === sessionId);
  if (slot === -1) {
    throw new Error(`no tab holds session ${sessionId}; strip holds: ${titles.join(' | ')}`);
  }
  return slot;
}

async function switchToSession(page: Page, sessionId: string): Promise<void> {
  const slot = await slotOfSession(page, sessionId);
  const tab = page.getByRole('tablist', { name: 'Open session tabs' }).getByRole('tab').nth(slot);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
}

/** Expand the Work dock section — session transitions re-collapse it. */
async function openWorkSection(page: Page): Promise<void> {
  const expand = page.getByTitle('Expand Work');
  if ((await expand.count()) > 0) await expand.click();
  await expect(page.locator('#panel-work')).toBeVisible({ timeout: 10_000 });
}

test.describe('per-session worklist', () => {
  test('each tab renders only its own todos and plan across switches', async ({ page, webui }) => {
    test.setTimeout(120_000);
    const x = { id: 'sess_e2e_worklist_x', title: 'Xray worklist fixture' };
    const y = { id: 'sess_e2e_worklist_y', title: 'Yankee worklist fixture' };
    const transcript = (session: typeof x) =>
      `${session.title}: persisted transcript used to confirm that the selected session finished replaying.`;
    await webui.seedSessions(
      [x, y].map((session) => ({ ...session, prompts: [transcript(session)] })),
    );
    await seedWorklist(webui.sessionsDir, x.id, X_TODOS, X_PLAN);
    await seedWorklist(webui.sessionsDir, y.id, Y_TODOS, Y_PLAN);
    const origin = await webui.start();
    await webui.open(page, origin);
    for (const session of [x, y]) {
      await sidePanel(page)
        .getByRole('button', { name: new RegExp(session.title) })
        .click();
      await expect(page.getByText(transcript(session), { exact: true })).toBeVisible({
        timeout: 20_000,
      });
    }
    const work = page.locator('#panel-work');

    // ── X's lists — and nothing from Y ──
    await switchToSession(page, x.id);
    await openWorkSection(page);
    await expect(work.getByText('Xray todo one')).toBeVisible({ timeout: 20_000 });
    await expect(work.getByText('Xray todo two')).toBeVisible();
    await expect(work.getByText('Yankee todo one')).toHaveCount(0);

    await work.getByRole('button', { name: /Plan/i }).click();
    await expect(work.getByText('Xray plan step one')).toBeVisible({ timeout: 20_000 });
    await expect(work.getByText('Xray plan step two')).toBeVisible();
    await expect(work.getByText('Yankee plan step one')).toHaveCount(0);

    // ── Y's lists — and none of X's ──
    await switchToSession(page, y.id);
    await openWorkSection(page);
    await work.getByRole('button', { name: /Todos/i }).click();
    await expect(work.getByText('Yankee todo one')).toBeVisible({ timeout: 20_000 });
    await expect(work.getByText('Xray todo one')).toHaveCount(0);
    await expect(work.getByText('Xray todo two')).toHaveCount(0);

    await work.getByRole('button', { name: /Plan/i }).click();
    await expect(work.getByText('Yankee plan step one')).toBeVisible({ timeout: 20_000 });
    await expect(work.getByText('Xray plan step one')).toHaveCount(0);

    // ── Back to X: survives the round trip, no Y bleed ──
    await switchToSession(page, x.id);
    await openWorkSection(page);
    await work.getByRole('button', { name: /Todos/i }).click();
    await expect(work.getByText('Xray todo one')).toBeVisible({ timeout: 20_000 });
    await expect(work.getByText('Yankee todo one')).toHaveCount(0);

    await work.getByRole('button', { name: /Plan/i }).click();
    await expect(work.getByText('Xray plan step one')).toBeVisible({ timeout: 20_000 });
    await expect(work.getByText('Yankee plan step one')).toHaveCount(0);
  });
});
