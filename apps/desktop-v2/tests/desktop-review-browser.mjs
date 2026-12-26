// Run alongside `bun tests/desktop-ui-browser.mjs --serve`, passing its fixture URL.
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const url = process.argv[2];
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/__desktop-ui$/);
const browser = await chromium.launch();
try {
  for (const mode of ['dark', 'light']) {
    const page = await browser.newPage({
      reducedMotion: 'reduce',
      viewport: { width: 1440, height: 900 },
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(url + (mode === 'light' ? '/light' : ''), { timeout: 90000 });
    await page.locator('.session-card').first().waitFor();
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    // These two production sheets are absent from the standalone fixture.
    for (const name of ['settings-workspace', 'legacy-controls'])
      await page.addStyleTag({ url: `/src/${name}.css?direct` });
    const search = page.getByRole('textbox', { name: 'Search sessions' });
    await search.fill('no-matching-session');
    await search.press('Tab');
    await page.keyboard.press('Enter');
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await page.getByRole('tab', { name: 'Attention' }).click();
    await search.fill('no-matching-session');
    await page.locator('.empty-state').getByRole('button', { name: 'All sessions' }).click();
    await expect(search).toBeFocused();
    await expect(page.locator('.session-card')).toHaveCount(4);
    const rail = page.locator('.rail');
    for (const [name, selector] of [
      ['Projects', '.projects-grid'],
      ['Activity', '.timeline'],
      ['Appearance', '.appearance-settings'],
      ['Mission control', '.sessions-region'],
    ]) {
      const target = rail.getByRole('button', { name, exact: true });
      await target.click();
      await expect(target).toHaveAttribute('aria-current', 'page');
      await expect(rail.locator('[aria-current=page]')).toHaveCount(1);
      await page.locator(selector).first().waitFor();
      await checkSize(page, name);
    }
    const home = page.locator('.project-item').filter({ hasText: 'WrongStack UI' });
    await home.click();
    const region = page.locator('.project-page-content');
    const tools = page.locator('.project-overview .project-tool');
    await tools.first().waitFor();
    const names = await tools.allInnerTexts();
    const pages = new Set();
    async function checkProject(name) {
      await expect(region).toHaveAttribute('aria-label', name);
      await region.locator(':scope > p[role=status]').waitFor({ state: 'hidden' });
      await checkSize(page, name);
      pages.add(name);
    }
    await checkProject('WrongStack UI');
    for (const name of ['Files', 'Changes', 'Memory', 'Kanban', 'Code Atlas']) {
      await page.locator('.explorer').getByRole('button', { name, exact: true }).first().click();
      await checkProject(name);
      await home.click();
      await tools.first().waitFor();
    }
    for (const [index, text] of names.entries()) {
      const name = text.split('\n')[0];
      if (name === 'WrongStack settings') continue;
      await tools.nth(index).click();
      await checkProject(name);
      if (name === 'Agent Roster') {
        await page.locator('.agent-workspace-tabs').getByText('Live fleet').click();
        await checkProject('Live fleet');
      }
      await home.click();
      await tools.first().waitFor();
    }
    assert.equal(pages.size, 26);
    await rail.getByRole('button', { name: 'Mission control', exact: true }).click();
    await page.locator('.session-card-main').first().click();
    const composer = page.locator('.native-composer');
    const draft = composer.locator('textarea');
    const send = composer.locator('.composer-send');
    await draft.fill('   ');
    await expect(send).toBeDisabled();
    await expect(send).toHaveCSS('opacity', '1');
    const idleFill = await send.evaluate((button) => getComputedStyle(button).backgroundColor);
    await draft.fill('Keep this draft while choosing a model');
    await expect(send).toBeEnabled();
    await expect(send).not.toHaveCSS('background-color', idleFill);
    const stop = page.getByRole('button', { name: 'Stop session', exact: true });
    await expect(stop.getByText('Stop session')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(stop).toBeVisible();
    await expect(stop.getByText('Stop session')).toBeHidden();
    const fold = page.locator('.composer-fold-controls');
    await fold.getByRole('button', { name: 'Collapse', expanded: true }).press('Enter');
    await expect(composer).toBeHidden();
    await fold.getByRole('button', { name: 'Expand input', expanded: false }).press('Space');
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue('Keep this draft while choosing a model');
    await page.setViewportSize({ width: 1440, height: 900 });
    const model = composer.locator('.model-selector');
    await model.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(model).toBeFocused();
    await expect(draft).toHaveValue('Keep this draft while choosing a model');
    await draft.fill('');
    await expect(send).toBeDisabled();
    const tabs = page.locator('.session-chat-navigation');
    const primary = tabs.locator('button[title]:not(.project-tools-button, .git-chip)');
    await expect(primary).toHaveCount(8);
    for (const tab of await primary.all()) {
      await tab.click();
      await expect(tab).toHaveAttribute('aria-current', 'page');
      await checkSize(page, await tab.getAttribute('title'));
    }
    const toolsButton = tabs.getByRole('button', { name: 'Tools', exact: true });
    for (const name of [
      'Side effects',
      'Processes',
      'MCP tasks',
      'History & recovery',
      'Available skills',
    ]) {
      await toolsButton.click();
      const dialog = page.getByRole('dialog');
      await dialog.getByText(name, { exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(toolsButton).toHaveAttribute('aria-current', 'page');
      await checkSize(page, name);
    }
    assert.deepEqual(errors, []);
    console.log(
      `${mode}: search recovery, four rail pages, ${pages.size} project pages and 13 session views passed`,
    );
    await page.close();
  }
} finally {
  await browser.close();
}

async function checkSize(page, name) {
  for (const [width, height] of [
    [1024, 768],
    [800, 600],
    [390, 800],
    [1280, 480],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      return [...document.querySelectorAll('html,.main-content,.project-page-content')].map(
        (e) => e.scrollWidth - e.clientWidth,
      );
    });
    assert.ok(
      overflow.every((n) => n <= 2),
      `${name} ${width}: ${overflow}`,
    );
  }
}
