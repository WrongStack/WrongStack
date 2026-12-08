import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const longPath = `docs/${'WorkspaceDocumentationArtifact'.repeat(3)}/layout-review.md`;
const unavailablePath = 'docs/unavailable.md';
const imagePath = 'docs/diagram.png';
const pixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';
const unavailable = `Diff could not be loaded: ${'workspaceartifact'.repeat(11)}`;

export async function checkChangesLayout({ page, check, base, output, theme, width }) {
  await page.goto(`${base}?changes-review=1&view=changes&theme=${theme}`);
  const files = page.getByTestId('changes-file-list');
  const main = page.locator('[data-workbench-view="changes"]');
  await expect(files).toBeVisible();
  await page.evaluate(
    ({ longPath, unavailablePath, unavailable, imagePath, pixel }) => {
      const { client } = window.fixture;
      const send = client.send;
      let writes = 0;
      client.send = (message) => {
        const sent = send(message);
        if (message.type === 'git.changes') {
          queueMicrotask(() =>
            client.emit({
              type: 'git.changes',
              payload: {
                requestId: message.payload.requestId,
                files: ['docs/readme.md', longPath, unavailablePath, imagePath].map((path) => ({
                  path,
                  status: 'M',
                  staged: false,
                  added: 1,
                  deleted: 1,
                })),
              },
            }),
          );
        }
        if (message.type === 'git.diff') {
          const path = message.payload.path;
          queueMicrotask(() =>
            client.emit({
              type: 'git.diff',
              payload:
                path === imagePath
                  ? { path, image: { old: pixel, new: pixel, oldBytes: 73, newBytes: 81 } }
                  : path === unavailablePath
                    ? { path, error: unavailable }
                    : {
                        path,
                        oldText: 'Documentation overview\nPrevious text',
                        newText: 'Documentation overview\nReview this text',
                      },
            }),
          );
        }
        if (message.type === 'files.write') {
          writes++;
          const error = writes === 1 ? 'Fixture write rejected.' : undefined;
          queueMicrotask(() =>
            client.emit({
              type: 'files.written',
              payload: { filePath: message.payload.filePath, success: !error, error },
            }),
          );
        }
        return sent;
      };
      client.getGitChanges();
    },
    { longPath, unavailablePath, unavailable, imagePath, pixel },
  );

  const row = files.getByTitle(longPath, { exact: true });
  await expect(files.getByTitle('docs/readme.md', { exact: true })).toBeVisible();
  await row.press('Enter');
  await expect(main.getByText('Review this text', { exact: true })).toBeVisible();

  await check('Changes file selection and keyboard quick actions', async () => {
    await row.focus();
    await page.keyboard.press('Tab');
    const stage = row.locator('..').getByTitle('Stage changes', { exact: true });
    await expect(stage).toBeFocused();
    await expect(stage.locator('..')).toHaveCSS('opacity', '1', { timeout: 1000 });
    await expect(row).toHaveAttribute('aria-pressed', 'true');
  });
  await check('Changes selected path stays readable', async () => {
    const title = main.getByTitle(longPath, { exact: true });
    const metrics = await title.evaluate((el) => ({
      width: el.clientWidth,
      content: el.scrollWidth,
    }));
    assert(
      metrics.content <= metrics.width + 1,
      `EXPECTED selected path to fit; ACTUAL ${JSON.stringify(metrics)}`,
    );
    await expect(main.getByRole('button', { name: 'Unified', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
  await check('Changes inline review restores focus on Escape and Save', async () => {
    const diff = main.getByRole('region', { name: 'Unified', exact: true });
    await diff.focus();
    await expect(diff).toBeFocused();
    const add = main.getByRole('button', { name: 'Comment on this line: 2', exact: true });
    await add.press('Enter');
    const editor = main.getByRole('textbox', { name: /Leave a review comment/ });
    await expect(editor).toBeFocused();
    await editor.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(add).toBeFocused({ timeout: 1000 });
    await add.press('Enter');
    await editor.fill('Review the documentation wording.');
    await editor.press('Control+Enter');
    await expect(
      main.getByText('Review the documentation wording.', { exact: true }),
    ).toBeVisible();
    await expect(add).toBeFocused();
    if (width < 640) {
      await add.blur();
      await expect(add).toHaveCSS('opacity', '1', { timeout: 1000 });
    }
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `changes-diff-${theme}-${width}.png`),
    });
  });
  await check('Changes error fits and a different file opens', async () => {
    await files.getByTitle(unavailablePath, { exact: true }).press('Enter');
    const error = main.getByText(unavailable, { exact: true });
    const size = await error.evaluate((el) => ({ width: el.clientWidth, content: el.scrollWidth }));
    assert(
      size.content <= size.width + 1,
      `EXPECTED diff error to reflow; ACTUAL ${JSON.stringify(size)}`,
    );
    await expect(main.getByRole('alert')).toHaveText(unavailable);
    await files.getByTitle('docs/readme.md', { exact: true }).press('Enter');
    await expect(error).toBeHidden();
    await expect(main.getByText('Review this text', { exact: true })).toBeVisible();
  });
  await check('Changes review tray keeps long file links readable', async () => {
    await main.getByRole('button', { name: 'Review (1)', exact: true }).click();
    const tray = main.getByRole('region', { name: 'Review comments' });
    const file = tray.getByRole('button', { name: longPath, exact: true });
    assert(
      await file.evaluate(
        (el) =>
          el.clientWidth >= el.scrollWidth - 1 &&
          el.getBoundingClientRect().right <=
            el.closest('section').getBoundingClientRect().right + 1,
      ),
    );
    await file.press('Enter');
    await expect(main.getByTitle(longPath, { exact: true }).first()).toBeVisible();
    await main.getByRole('button', { name: 'Review (1)', exact: true }).click();
  });
  await check('Monaco edit reports a rejected write and can retry', async () => {
    await main.getByTitle('Side-by-side editable diff', { exact: true }).click();
    const modified = main.locator('.monaco-diff-editor .editor.modified .view-lines');
    await expect(modified).toBeVisible({ timeout: 15000 });
    const diff = main.locator('.monaco-diff-editor');
    const split = /\bside-by-side\b/;
    if ((await diff.boundingBox()).width < 560) await expect(diff).not.toHaveClass(split);
    else await expect(diff).toHaveClass(split);
    await modified.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' updated');
    const apply = main.getByRole('button', { name: 'Apply', exact: true });
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect(main.getByRole('alert')).toHaveText('Fixture write rejected.');
    await apply.click();
    await expect(main.getByRole('button', { name: 'Applied', exact: true })).toBeDisabled();
    await expect(main.getByRole('alert')).toHaveCount(0);
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `changes-monaco-${theme}-${width}.png`),
    });
  });
  await check('Image diff comparison fits and supports keyboard blending', async () => {
    await files.getByTitle(imagePath, { exact: true }).press('Enter');
    const image = main.getByRole('img', { name: /diagram.png/ });
    await expect(image).toHaveCount(2);
    const body = image.first().locator('../../..');
    await body.evaluate((el) => {
      el.style.maxWidth = '210px';
    });
    assert(await body.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    const onion = main.getByRole('button', { name: 'Onion skin' });
    await onion.press('Enter');
    await expect(onion).toHaveAttribute('aria-pressed', 'true');
    const slider = main.getByRole('slider', { name: 'Working tree opacity' });
    await slider.press('Home');
    await expect(image.last()).toHaveCSS('opacity', '0');
    await slider.press('End');
    await expect(image.last()).toHaveCSS('opacity', '1');
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `changes-image-${theme}-${width}.png`),
    });
  });
}
