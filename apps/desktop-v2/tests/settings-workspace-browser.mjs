import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { settingsNavigation } from '../src/settings-navigation.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({
  root,
  configFile: join(root, 'vite.config.ts'),
  server: {
    host: '127.0.0.1',
    port: 0,
    strictPort: false,
    watch: { ignored: ['**/src-tauri/**', '**/dist*/**'] },
  },
});
// Use the real Desktop entry and settings components with an isolated profile transport.
const profile = `
  import {emptyEngineState} from '/src/engine-state.ts';
  let saved = { logLevel: 'info', auditLevel: 'standard', debugStream: false, maxIterations: 30 };
  window.settingsFixture = { writes: 0, failLoad: true, reject: true, release: null };
  const state = {...emptyEngineState, connected: true, needsSetup: false};
  const send = async () => {};
  const command = async (type, payload) => {
    const fixture = window.settingsFixture;
    if (type === 'prefs.get') {
      if (fixture.failLoad) throw new Error('Test profile is temporarily unavailable');
      return {...saved};
    }
    if (type === 'prefs.update') {
      fixture.writes++;
      if (fixture.reject) {
        await new Promise(resolve => { fixture.release = resolve; });
        throw new Error('Test profile rejected the update');
      }
      saved = {...saved, ...payload};
    }
    return {};
  };
  export const useProfileEngine = () => ({state, send, command});
  export const useEngine = useProfileEngine;
  export const useProjectEngine = useProfileEngine;
`;

let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  for (const [width, height, mode] of [
    [1440, 900, 'dark'],
    [800, 550, 'light'],
    [390, 700, 'dark'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(10000);
    await page.addInitScript((mode) => {
      localStorage.setItem('wrongstack.desktop.language', 'en');
      localStorage.setItem('wrongstack.desktop.appearance', JSON.stringify({ mode }));
    }, mode);
    for (const [module, body] of [
      ['**/src/RuntimeGate.tsx*', 'export const RuntimeGate = ({children}) => children'],
      ['**/src/useEngine.ts*', profile],
    ]) {
      await page.route(module, (route) => route.fulfill({ contentType: 'text/javascript', body }));
    }
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button', { name: 'WrongStack settings', exact: true }).click();
    const settings = page.locator('.wrongstack-settings');
    const nav = settings.getByRole('navigation');
    const picker = nav.getByRole('combobox', { name: 'Settings section' });
    const search = nav.getByRole('textbox', { name: 'Search WrongStack settings' });
    const go = async (id, name) => {
      if (width > 1000) await nav.getByRole('button', { name, exact: true }).click();
      else {
        // The narrow picker is a Radix Select: open it and choose the section's option.
        await picker.click();
        await page.locator(`[role="option"][data-section="${id}"]`).click();
      }
      await expect(settings.locator('.settings-detail')).toHaveAccessibleName(name);
    };
    await settings.getByRole('alert').filter({ hasText: 'temporarily unavailable' }).waitFor();
    await page.evaluate(() => {
      window.settingsFixture.failLoad = false;
    });
    await settings.getByRole('button', { name: 'Try again' }).click();
    await go('logging', 'Logs & diagnostics');
    if (width > 1000)
      await expect(settings.getByRole('region', { name: 'Logs & diagnostics' })).toBeFocused();
    await search.fill('my approval');
    await go('execution', 'Execution & permissions');
    await expect(settings.locator('.settings-category')).toContainText('my approval');
    const budget = settings.getByLabel('Iteration budget', { exact: true });
    await expect(budget).toHaveAccessibleDescription(/step limit.*Zero means unlimited/);
    await search.press('Escape');
    await go('logging', 'Logs & diagnostics');
    await search.fill('  missing-settings-fixture  ');
    await expect(nav.getByRole('status')).toContainText('No settings found');
    if (width <= 1000) await expect(picker).toHaveText('Logs & diagnostics');
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();

    // A Radix Select: the trigger shows the chosen option; choosing opens its listbox.
    const level = settings.getByRole('combobox', { name: 'Log detail', exact: true });
    const choose = async (name) => {
      await level.click();
      await page.getByRole('option', { name: new RegExp(`^${name}`, 'i') }).click();
    };
    await expect(level).toHaveText(/^info/i);
    await choose('warn');
    const debug = settings.getByRole('switch', { name: 'Stream diagnostics' });
    await debug.focus();
    await debug.press('Space');
    await expect(debug).toHaveAttribute('aria-checked', 'true');
    await expect(debug).toHaveAccessibleDescription(/provider streaming diagnostics/);
    await expect(debug).toHaveAccessibleDescription(/unsaved change/);
    await expect(settings.locator('.setting-state')).toHaveText('On');
    const marks = settings.locator('.setting-changed');
    await expect(marks).toHaveCount(2);
    const save = settings.getByRole('button', { name: 'Save settings' });
    await save.click();
    await expect(settings.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    await expect(debug).toBeDisabled();
    // The Radix Select trigger is a button in the disabled fieldset: it cannot open mid-save.
    await expect(level).toBeDisabled();
    await level.click({ force: true });
    await expect(page.getByRole('listbox')).toHaveCount(0);
    assert.equal(await page.evaluate(() => window.settingsFixture.writes), 1);
    await page.evaluate(() => window.settingsFixture.release());
    await expect(settings.getByRole('alert')).toContainText('Test profile rejected the update');
    await expect(marks).toHaveCount(2);
    await expect(level).toHaveText(/^warn/i);
    await expect(debug).toHaveAttribute('aria-checked', 'true');
    await page.evaluate(() => {
      window.settingsFixture.reject = false;
    });
    await save.click();
    await expect(
      settings.getByRole('status').filter({ hasText: 'saved to your active profile' }),
    ).toBeVisible();
    await expect(marks).toHaveCount(0);
    await go('context', 'Context & reasoning');
    await go('logging', 'Logs & diagnostics');
    await expect(level).toHaveText(/^warn/i);
    await choose('error');
    await settings.getByRole('button', { name: /Discard/ }).click();
    await expect(level).toHaveText(/^warn/i);
    // Every section: wide windows list them as buttons (opened by name); narrow windows read
    // the picker's options (opened by id).
    await expect(marks).toHaveCount(0);
    const readSections = (items) => items.map((item) => [item.dataset.section, item.textContent]);
    let sections;
    if (width > 1000) {
      sections = await nav.locator(':scope > button').evaluateAll(readSections);
    } else {
      await picker.click();
      sections = await page.locator('[role="option"][data-section]').evaluateAll(readSections);
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(
      sections.map(([id]) => id),
      settingsNavigation.map(({ id }) => id),
    );
    assert.ok(sections.length >= 20, `${width}px: only ${sections.length} sections listed`);
    for (const [id, name] of sections) {
      assert.doesNotMatch(name, /^settings\.section\./);
      await go(id, name);
      await expect(settings.locator('.settings-category p')).toHaveText(/\?$/);
      await expect(settings.locator('.settings-slip svg')).toBeVisible();
      const overflow = await settings.evaluate((el) => el.scrollWidth - el.clientWidth);
      assert.ok(overflow <= 2, `${width}px / ${id}: settings overflow by ${overflow}px`);
    }
    await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    const appearance = page.locator('.appearance-settings');
    await expect(appearance.locator('.mode-preview:visible')).toHaveCount(3);
    await expect(appearance.locator('.density-preview:visible')).toHaveCount(2);
    const theme = appearance.getByRole('button', {
      name: mode === 'dark' ? 'Light' : 'Dark',
      exact: true,
    });
    await theme.press('Enter');
    await expect(theme).toHaveAttribute('aria-pressed', 'true');
    assert.ok(
      await appearance.evaluate((el) => el.scrollWidth - el.clientWidth <= 2),
      'Appearance reflows without overflow',
    );
    assert.deepEqual(errors, [], `${width}px browser errors`);
    console.log(
      `Settings: ${sections.length} sections, save recovery and keyboard controls at ${width}×${height} (${mode})`,
    );
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
