import { expect, type Page } from '@playwright/test';

export function sessionTabs(page: Page) {
  return page.getByRole('tablist', { name: 'Open session tabs' });
}

export async function closeStartupTab(page: Page): Promise<void> {
  const startup = sessionTabs(page).getByRole('tab', { name: /\(empty session\)/i });
  if (!(await startup.isVisible())) return;
  await startup.click();
  await expect(startup).toHaveAttribute('aria-selected', 'true');
  await startup.getByRole('button', { name: 'Close tab', exact: true }).click();
  const confirm = page.getByRole('dialog').getByRole('button', {
    name: /^(Interrupt and Close|Close Tab)$/i,
  });
  await expect
    .poll(async () => (await confirm.isVisible()) || (await startup.count()) === 0)
    .toBe(true);
  if (await confirm.isVisible()) await confirm.click();
  await expect(startup).toHaveCount(0);
}
