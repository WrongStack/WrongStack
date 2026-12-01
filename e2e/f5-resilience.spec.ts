import { expect, type Page } from '@playwright/test';
import { sidePanel } from './helpers/side-panel';
import { test } from './helpers/standalone-webui';

const session = {
  id: 'sess_e2e_refresh',
  title: 'Refresh resilience fixture',
  prompts: [
    'Refresh resilience fixture transcript with a persisted message marker REFRESH-PERSISTED-ONE',
  ],
};
const transcript = /REFRESH-PERSISTED-ONE/;

async function expectActiveSession(page: Page): Promise<void> {
  const active = page
    .getByRole('tablist', { name: 'Open session tabs' })
    .getByRole('tab', { selected: true });
  await expect(active).toHaveAttribute('title', new RegExp(session.id));
}

test.describe('F5 resilience', () => {
  test.setTimeout(120_000);

  test('the active session and its transcript survive two reloads', async ({ page, webui }) => {
    await webui.seedSessions([session]);
    const origin = await webui.start();
    await webui.open(page, origin);
    await sidePanel(page)
      .getByRole('button', { name: new RegExp(session.title) })
      .click();
    await expectActiveSession(page);
    await expect(page.getByText(transcript)).toBeVisible({ timeout: 20_000 });

    for (let reload = 0; reload < 2; reload++) {
      await page.reload();
      await expectActiveSession(page);
      await expect(page.getByText(transcript)).toBeVisible({ timeout: 20_000 });
    }
  });

  test('reopens the selected workspace after reload', async ({ page, webui }) => {
    const origin = await webui.start();
    await webui.open(page, origin);
    await page.getByRole('button', { name: /open sessions dashboard/i }).click();
    await expect(page.getByTestId('sessions-workspace')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('sessions-workspace')).toBeVisible();
  });

  test('recovers the UI from an invalid stored session', async ({ page, webui }) => {
    const origin = await webui.start();
    await webui.open(page, origin);
    await page.evaluate(() => {
      localStorage.setItem(
        'wrongstack-session',
        JSON.stringify({
          state: { session: 'not-an-object', projectName: 'forged' },
          version: 1,
        }),
      );
    });
    await page.goto(`${origin}/refresh-debug`);
    await expect(page.getByRole('heading', { name: /F5 Resilience Verifier/i })).toBeVisible();
    await expect(page.getByText(/Active session pointer/i)).toBeVisible();
    await expect(page.getByText('not-an-object')).toHaveCount(0);
    await expect(page.getByText('forged', { exact: true })).toHaveCount(0);
  });
});
