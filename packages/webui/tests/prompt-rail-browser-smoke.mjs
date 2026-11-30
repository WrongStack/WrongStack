// Prompt rail browser smoke.
//
// Mounts the real ChatView (real VList, real CSS) over a seeded 30-turn
// conversation and checks what jsdom cannot: the rail is hit-testable inside
// the overflow-hidden chat surface, its tooltip stays inside that surface,
// choosing a tick puts that prompt at the top of the transcript, the rail
// tracks the prompt being read, and a jump made while an answer is streaming
// is not pulled back to the end by the next chunk.
//
// Run: bun --bun packages/webui/tests/prompt-rail-browser-smoke.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const virtualId = 'virtual:prompt-rail-smoke';
const source = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { ChatView } from '/src/components/ChatView/index.tsx';
import { getWSClient } from '/src/lib/ws-client.ts';
import { useChatStore, useConfigStore } from '/src/stores/index.ts';
import { useLocalPrefs } from '/src/stores/local-prefs.ts';

useLocalPrefs.getState().set({ uiLocale: 'en' });
const client = getWSClient(useConfigStore.getState().wsUrl);
client.send = () => ({ requestId: 'prompt-rail-smoke' });
const chat = useChatStore.getState();
const paragraph = 'The answer explains the change in some detail so that each turn is tall. ';
for (let n = 1; n <= 30; n++) {
  chat.addMessage({ id: 'u' + n, role: 'user', content: 'Prompt number ' + n + ': ' + 'please look at module ' + n + ' and '.repeat(n % 4) + 'report back.' });
  // The last two turns are short, so the end of the conversation cannot bring prompt 29 to the top.
  chat.addMessage({ id: 'a' + n, role: 'assistant', content: n >= 29 ? 'Short answer.' : Array.from({ length: 6 }, () => paragraph.repeat(4)).join('\\n\\n') });
}
window.__stream = () => {
  const store = useChatStore.getState();
  store.setLoading(true);
  const id = store.addMessage({ role: 'assistant', content: 'streaming ', streaming: true });
  let left = 12;
  const timer = setInterval(() => {
    useChatStore.getState().appendToMessage(id, paragraph.repeat(3) + '\\n\\n');
    if (--left === 0) clearInterval(timer);
  }, 60);
};
createRoot(document.getElementById('root')).render(
  React.createElement('div', { style: { height: '100vh', display: 'flex', flexDirection: 'column' } },
    React.createElement(ChatView),
  ),
);
`;

const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
  plugins: [
    {
      name: 'prompt-rail-smoke',
      resolveId(id) {
        if (id === virtualId) return `\0${virtualId}.tsx`;
      },
      load(id) {
        if (id === `\0${virtualId}.tsx`) return source;
      },
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          if (req.url !== '/__prompt_rail_smoke') return next();
          res.setHeader('Content-Type', 'text/html');
          res.end(
            await vite.transformIndexHtml(
              req.url,
              '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@id/virtual:prompt-rail-smoke"></script></body></html>',
            ),
          );
        });
      },
    },
  ],
});
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const address = server.httpServer.address();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${address.port}/__prompt_rail_smoke`);
  const rail = page.getByRole('navigation', { name: 'Your prompts' });
  await rail.waitFor();
  const ticks = rail.getByRole('button');
  assert.equal(await ticks.count(), 30);
  const surface = await page.locator('.ws-chat-surface').boundingBox();
  const railBox = await rail.boundingBox();
  assert(surface && railBox);
  assert(railBox.x >= surface.x && railBox.x + railBox.width <= surface.x + surface.width);
  // The rail is following the end, so the newest prompt is current.
  assert.equal(await ticks.nth(29).getAttribute('aria-current'), 'location');

  // Hover: the real tick is under the pointer, and its tooltip stays inside the surface.
  const fifth = ticks.nth(4);
  const fifthBox = await fifth.boundingBox();
  assert(fifthBox);
  const hit = await page.evaluate(
    ([x, y]) => {
      const tick = document.elementFromPoint(x, y);
      return `${tick?.getAttribute('aria-label')}: ${tick?.getAttribute('aria-description')}`;
    },
    [fifthBox.x + fifthBox.width / 2, fifthBox.y + fifthBox.height / 2],
  );
  assert.match(hit ?? '', /^Prompt 5: Prompt number 5/);
  await fifth.hover();
  const tip = page.locator('.prompt-rail-tip');
  await tip.waitFor();
  assert.match((await tip.textContent()) ?? '', /#5\s*Prompt number 5/);
  const tipBox = await tip.boundingBox();
  assert(tipBox);
  assert(tipBox.x >= surface.x && tipBox.x + tipBox.width <= railBox.x);
  assert(tipBox.y >= surface.y && tipBox.y + tipBox.height <= surface.y + surface.height);

  // Click: prompt 5 lands at the top of the transcript and becomes current.
  await fifth.click();
  const promptTop = async (n) =>
    page.evaluate((text) => {
      const view = document.querySelector('[role="log"]');
      const node = Array.from(view.querySelectorAll('*')).find(
        (element) => element.childElementCount === 0 && element.textContent?.startsWith(text),
      );
      if (!node) return null;
      return node.getBoundingClientRect().top - view.getBoundingClientRect().top;
    }, `Prompt number ${n}:`);
  await page.waitForFunction(() =>
    document.querySelectorAll('.prompt-rail-tick')[4]?.getAttribute('aria-current'),
  );
  const top5 = await promptTop(5);
  assert(top5 !== null && top5 >= 0 && top5 < 140, `prompt 5 at ${top5}px`);

  // Streaming: a jump made while an answer streams is not pulled back to the end.
  // Follow the end first, so the jump has to release that following. The wait outlasts the
  // jump's settling window: a scroll inside it counts as the jump itself.
  await page.mouse.move(10, 10);
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const view = document.querySelector('[role="log"]');
    view.scrollTop = view.scrollHeight;
  });
  await page.waitForFunction(() =>
    document.querySelectorAll('.prompt-rail-tick')[29]?.getAttribute('aria-current'),
  );
  await page.evaluate(() => window.__stream());
  await page.waitForTimeout(150);
  await ticks.nth(2).click();
  await page.waitForTimeout(1000);
  const top3 = await promptTop(3);
  assert(top3 !== null && top3 >= 0 && top3 < 140, `prompt 3 at ${top3}px while streaming`);
  assert.equal(await ticks.nth(2).getAttribute('aria-current'), 'location');

  // Keyboard: arrows move between ticks, Enter jumps.
  await ticks.nth(2).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() =>
    document.querySelectorAll('.prompt-rail-tick')[3]?.getAttribute('aria-current'),
  );

  // Tail: at the end, choosing the second-to-last prompt keeps that tick marked even though
  // the view cannot scroll it to the top, until the reader scrolls themselves.
  await page.evaluate(() => {
    const view = document.querySelector('[role="log"]');
    view.scrollTop = view.scrollHeight;
  });
  await page.waitForTimeout(300);
  await ticks.nth(28).click();
  await page.waitForTimeout(500);
  assert.equal(await ticks.nth(28).getAttribute('aria-current'), 'location');
  const logBox = await page.locator('[role="log"]').boundingBox();
  assert(logBox);
  await page.mouse.move(logBox.x + 200, logBox.y + 200);
  await page.mouse.wheel(0, 4000);
  await page.waitForFunction(() =>
    document.querySelectorAll('.prompt-rail-tick')[29]?.getAttribute('aria-current'),
  );

  // The rail sits in the gutter: never over the scrollbar, and clear of the message column.
  const layout = [];
  for (const width of [1280, 900, 700]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(200);
    const measured = await page.evaluate(() => {
      const view = document.querySelector('[role="log"]');
      const box = view.getBoundingClientRect();
      const rail = document.querySelector('.prompt-rail-track').getBoundingClientRect();
      const text = Array.from(view.querySelectorAll('.markdown-content')).map(
        (node) => node.getBoundingClientRect().right,
      );
      return {
        railLeft: rail.left,
        railRight: rail.right,
        scrollbarLeft: box.left + view.clientWidth,
        textRight: Math.max(...text),
      };
    });
    assert(measured.railRight <= measured.scrollbarLeft + 0.5, JSON.stringify(measured));
    assert(measured.railLeft >= measured.textRight, JSON.stringify(measured));
    layout.push({ width, ...measured });
  }

  // Narrow screens drop the rail rather than covering the text.
  await page.setViewportSize({ width: 600, height: 800 });
  assert.equal(await rail.isVisible(), false);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, ticks: 30, top5, top3, layout }));
} finally {
  await browser.close();
  await server.close();
}
