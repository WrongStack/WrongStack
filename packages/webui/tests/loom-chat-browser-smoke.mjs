// Run with: bun --bun packages/webui/tests/loom-chat-browser-smoke.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const route = '/__loom_chat_smoke';
const virtualId = 'virtual:loom-chat-smoke';
const source = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { ChatView } from '/src/components/ChatView/index.tsx';
import { getWSClient } from '/src/lib/ws-client.ts';
import { useChatStore, useConfigStore, useSessionStore } from '/src/stores/index.ts';
import { useLocalPrefs } from '/src/stores/local-prefs.ts';
const sessionId = 'loom-smoke';
const ref = 'bundled:fixture';
useLocalPrefs.getState().set({ uiLocale: 'en', enhanceEnabled: false });
useSessionStore.setState({ session: { id: sessionId, startedAt: 1, provider: 'fixture', model: 'fixture' } });
useChatStore.getState().addMessage({ role: 'user', content: 'Fix the failing parser tests' });
const client = getWSClient(useConfigStore.getState().wsUrl);
Object.defineProperty(client, 'isConnected', { get: () => useConfigStore.getState().wsStatus.state === 'open' });
window.loomFixture = { launches: [], approvals: [], chat: [], mode: 'ready' };
window.loomFixture.connect = (connected) => useConfigStore.getState().setWsStatus({ state: connected ? 'open' : 'closed' });
window.loomFixture.connect(true);
const emit = (type, payload) => queueMicrotask(() => client.emit({ type, payload }));
window.loomFixture.finishAgent = () => {
  const run = { runId: 'lr_20261215121000_abcdef', ref:'bundled:repeat-check', status:'success', startedBy:'agent', workRef:'goal:b1:c1', costUsd:0.25, maxCostUsd:2, result:'PRIVATE_OUTPUT', checks:[{step:'test',attempt:1,outcome:'failed',exitCode:7}] };
  window.loomFixture.runs = [run, ...window.loomFixture.runs];
  emit('loom.chat.state', {sessionId, runs:window.loomFixture.runs});
};
client.send = ({ type, payload }) => {
  const fixture = window.loomFixture;
  if (type === 'user_message') fixture.chat.push(payload);
  if (type === 'loom.state.get' && fixture.mode !== 'loading') {
    emit('loom.state', { ...payload, available: true, runs: [], approvals: [], library: fixture.mode === 'empty' ? [] : [{ kind: 'pipeline', tier: 'bundled', id: 'fixture', ref }, { kind: 'pipeline', tier: 'bundled', id:'make-it-pass', ref:'bundled:make-it-pass' }] });
  } else if (type === 'loom.pipeline.get') {
    emit('loom.pipeline', { ...payload, inputs: [{ name: 'task', type: 'string', required: true }], issues: [] });
  } else if (type === 'loom.chat.list') {
    emit('loom.chat.state', { ...payload, runs: fixture.runs ?? [] });
  } else if (type === 'loom.chat.start') {
    fixture.launches.push(payload);
    fixture.runs = [{ runId: 'lr_fixture', ref, status: 'waiting', approval: { seq: 4, node: 'review', message: 'Continue the fixture?', options: ['Continue'] } }];
    emit('loom.chat.state', { ...payload, runs: fixture.runs });
  } else if (type === 'loom.chat.approve') {
    fixture.approvals.push(payload);
    fixture.runs = [{ runId: 'lr_fixture', ref, status: 'success', result: 'Fixture finished' }];
    emit('loom.chat.state', { ...payload, runs: fixture.runs });
  }
  return true;
};
createRoot(document.getElementById('root')).render(
  React.createElement('main', { style: { height: '100vh', display: 'flex', flexDirection: 'column' } }, React.createElement(ChatView)),
);
`;

const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
  plugins: [
    {
      name: 'loom-chat-smoke',
      resolveId: (id) => (id === virtualId ? `\0${virtualId}.tsx` : undefined),
      load: (id) => (id === `\0${virtualId}.tsx` ? source : undefined),
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          if (req.url !== route) return next();
          res.setHeader('Content-Type', 'text/html');
          res.end(
            await vite.transformIndexHtml(
              route,
              `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@id/${virtualId}"></script></body></html>`,
            ),
          );
        });
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}${route}`);
  const input = page.getByPlaceholder(/Message the agent/);
  const review = page.getByRole('form', { name: 'Review Loom run' });
  const launch = page.getByRole('button', { name: 'Run Loom pipeline', exact: true });
  const activity = page.getByRole('button', { name: /^Loom activity/ });
  const dialog = page.getByRole('dialog');
  const confirm = review.getByRole('button', { name: 'Confirm and run' });
  const panel = page.getByRole('region', { name: 'Loom in this conversation' });
  await expect(input).toBeVisible();
  await expect(launch).toHaveCount(0);
  await expect(activity).toHaveCount(0);
  const originalY = (await input.boundingBox()).y;
  await input.fill('/loom run fixture {"task":');
  await input.press('Enter');
  await expect(review.getByLabel('Pipeline')).toHaveValue('bundled:fixture');
  await expect(dialog).toBeVisible();
  assert.equal((await input.boundingBox()).y, originalY);
  const inputs = review.getByLabel('Inputs (JSON object)');
  await expect(inputs).toHaveValue('{"task":');
  await confirm.click();
  await expect(panel.getByRole('alert')).toHaveText(/Inputs must be a JSON object/);
  await expect(inputs).toBeFocused();
  await inputs.fill('{"task":"read this diff"}');
  assert.deepEqual(
    await page.evaluate(() => [window.loomFixture.chat, window.loomFixture.launches]),
    [[], []],
  );
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 700 },
    { width: 1280, height: 480 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(input).toBeInViewport();
    await confirm.scrollIntoViewIfNeeded();
    await expect(confirm).toBeInViewport();
    const box = await review.boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= viewport.width);
  }
  await confirm.focus();
  await confirm.press('Enter');
  await expect(panel.getByText('Continue the fixture?')).toBeVisible();
  const [submitted] = await page.evaluate(() => window.loomFixture.launches);
  assert.equal(submitted.sessionId, 'loom-smoke');
  assert.deepEqual(submitted.inputs, { task: 'read this diff' });
  assert.equal(await page.evaluate(() => window.loomFixture.launches.length), 1);
  await panel.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(panel.getByText('Succeeded')).toBeVisible();
  await panel.getByText('Result', { exact: true }).click();
  await expect(panel.getByText('Fixture finished')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(activity).toBeVisible();
  await expect(page.getByText('Fixture finished')).toHaveCount(0);
  await activity.click();
  await expect(panel.getByText('Succeeded')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(activity).toBeFocused();
  await input.fill('Keep this draft');
  await page.evaluate(() => window.loomFixture.finishAgent());
  await activity.click();
  const followUp = panel.getByRole('button', { name: 'Continue with result' });
  await expect(panel.getByText('exit 7')).toBeVisible();
  await expect(panel.getByText('goal:b1:c1')).toBeVisible();
  for (const [width, height] of [
    [1280, 800],
    [390, 700],
    [1280, 480],
  ]) {
    await page.setViewportSize({ width, height });
    await followUp.scrollIntoViewIfNeeded();
    await expect(followUp).toBeInViewport({ ratio: 0.99 });
    assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
  }
  await followUp.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(
    /^Keep this draft\nUse loom_result for run lr_20261215121000_abcdef/,
  );
  assert(!(await input.inputValue()).includes('PRIVATE_OUTPUT'));
  assert.deepEqual(await page.evaluate(() => window.loomFixture.chat), []);
  await input.fill('/loom run');
  await input.press('Enter');
  await review.getByRole('button', { name: 'Review suggestion' }).press('Enter');
  await expect(review.getByLabel('Pipeline')).toHaveValue('bundled:make-it-pass');
  await expect(review.getByRole('textbox', { name: /task/ })).toHaveValue('');
  await review.getByLabel('Pipeline').selectOption('bundled:fixture');
  const task = review.getByRole('textbox', { name: /task/ });
  await expect(task).toBeVisible();
  await expect(inputs).toHaveCount(0);
  await task.fill('another task');
  await review.getByRole('button', { name: 'Close review' }).click();
  await expect(input).toBeFocused();
  assert.equal(await page.evaluate(() => window.loomFixture.launches.length), 1);
  await page.evaluate(() => {
    window.loomFixture.mode = 'loading';
  });
  await input.fill('/loom run');
  await input.press('Enter');
  await expect(review.getByText('Loading pipelines…')).toBeVisible();
  await page.evaluate(() => {
    window.loomFixture.mode = 'empty';
  });
  await review.getByRole('button', { name: 'Reload pipelines' }).click();
  await expect(review.getByText(/No trusted pipelines/)).toBeVisible();
  await expect(confirm).toBeDisabled();
  await page.evaluate(() => window.loomFixture.connect(false));
  await expect(panel.getByText(/Loom is offline/)).toBeVisible();
  await expect(confirm).toBeDisabled();
  assert.deepEqual(errors, []);
  console.log(
    'Loom chat: typed review, confirmation, approval, loading, empty and offline states passed at three viewport sizes.',
  );
} finally {
  try {
    await browser?.close();
  } finally {
    await server.close();
  }
}
