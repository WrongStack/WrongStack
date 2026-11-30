import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer, transformWithOxc } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = `
import {createRoot} from 'react-dom/client';
import {ConversationNotices} from '/src/ConversationNotices.tsx';
import {conversationNotice} from '/src/conversation-notices.ts';

const at = Date.now();
const made = (type, payload, id) => {
  const notice = conversationNotice(type, payload, id, at);
  if (!notice) throw new Error('no notice for ' + type);
  return notice;
};
const notices = [
  made('delegation.delivery_pending', {delegationIds: ['d1']}, 'a'),
  made('delegation.auto_wake_started', {delegationIds: ['d1']}, 'b'),
  made('delegation.auto_wake_suppressed', {reason: 'chain_cap'}, 'c'),
  made('provider.model_rerouted', {served: 'b', requested: 'a'}, 'd'),
  made('provider.stream_error', {eventType: 'ping', message: 'bad frame'}, 'e'),
];
createRoot(document.getElementById('root')).render(<ConversationNotices notices={notices}/>);
`;
const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  server: { host: '127.0.0.1', port: 0 },
  plugins: [
    {
      name: 'conversation-notices-browser-fixture',
      resolveId(id) {
        if (id === 'virtual:conversation-notices') return '\0conversation-notices.tsx';
      },
      async load(id) {
        if (id === '\0conversation-notices.tsx')
          return (await transformWithOxc(source, 'fixture.tsx', { jsx: { runtime: 'automatic' } }))
            .code;
      },
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url !== '/__conversation-notices') return next();
          res.setHeader('Content-Type', 'text/html');
          res.end(
            await server.transformIndexHtml(
              req.url,
              '<div id="root"></div><script type="module" src="/@id/virtual:conversation-notices"></script>',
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(server.resolvedUrls.local[0] + '__conversation-notices', {
    waitUntil: 'domcontentloaded',
    timeout: 45_000,
  });
  await page.locator('.conversation-notice').first().waitFor();
  const rows = page.locator('.conversation-notice');
  assert.equal(await rows.count(), 5, 'all five notices render on arrival');
  const before = (await page.locator('.conversation-notices').textContent()) ?? '';
  for (const text of [
    'Background delegation result ready (d1).',
    'Auto-wake: a background delegation result arrived (d1); the leader started a new turn.',
    'Auto-wake paused: 1 background result held after too many consecutive woken turns',
    'instead of a',
    'Provider stream warning (ping): bad frame.',
  ])
    assert.ok(before.includes(text), `missing on arrival: ${text}`);

  // Real time, real browser: the passing notices must leave the screen on their own.
  await page.waitForFunction(
    () => document.querySelectorAll('.conversation-notice').length === 1,
    null,
    { timeout: 12_000 },
  );
  const after = (await page.locator('.conversation-notices').textContent()) ?? '';
  assert.ok(after.includes('Provider stream warning'), 'the lasting notice stays');
  for (const text of [
    'Background delegation result ready',
    'Auto-wake:',
    'Auto-wake paused:',
    'instead of a',
  ])
    assert.ok(!after.includes(text), `still on screen after the window: ${text}`);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Desktop conversation notices passed in Chromium (real-time dismissal)');
} finally {
  await browser?.close();
  await server.close();
}
