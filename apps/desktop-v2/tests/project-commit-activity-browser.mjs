import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { build } from 'vite';

// Bundle just the overview widget in memory, replacing the project engine boundary.
const id = 'virtual:commit-calendar';
const result = await build({
  configFile: false,
  logLevel: 'error',
  oxc: { jsx: { runtime: 'automatic' } },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    minify: false,
    lib: { entry: id, name: 'ActivityTest', formats: ['iife'] },
  },
  plugins: [
    {
      name: 'commit-calendar-test',
      resolveId(value) {
        if (value.endsWith(id)) return '\0calendar.js';
      },
      load(value) {
        if (value !== '\0calendar.js') return;
        return `
        import {createElement} from 'react';
        import {createRoot} from 'react-dom/client';
        import {ProjectCommitActivity} from '/src/ProjectCommitActivity.tsx';
        import '/src/styles.css'; import '/src/brand-tokens.css'; import '/src/appearance.css';
        import '/src/project.css'; import '/src/project-overview.css'; import '/src/square-corners.css';
        const root = createRoot(document.querySelector('main'));
        window.show = key => root.render(createElement(ProjectCommitActivity, {key,
          command: async (method, opts) => {
            if (method !== 'git.history' || !opts.activity) throw Error('unexpected command');
            if (key === 'error') throw Error('offline');
            if (key === 'pending') return new Promise(resolve => { window.finish = resolve; });
            if (key === 'folder') return {activity:null};
            return {activity:{today:'2024-03-01',counts:key === 'empty' ? {} : {
              '2024-02-29':1, '2024-03-01':9, '2024-03-02':100, '2023-01-01':100
            }}};
          }
        }));`;
      },
    },
  ],
});
const output = [result].flat().flatMap((bundle) => bundle.output);
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setContent('<main class="project-overview"></main>');
  for (const file of output) {
    if (file.type === 'asset' && file.fileName.endsWith('.css'))
      await page.addStyleTag({ content: file.source });
    if (file.type === 'chunk') await page.addScriptTag({ content: file.code });
  }
  await page.waitForFunction(() => !!window.show);
  const cells = page.getByRole('button');
  for (const [width, height] of [
    [1440, 900],
    [390, 800],
    [1280, 480],
  ]) {
    await page.setViewportSize({ width, height });
    for (const mode of ['light', 'dark']) {
      await page.evaluate((mode) => {
        document.documentElement.dataset.mode = mode;
        window.show('folder');
      }, mode);
      await cells.first().waitFor({ state: 'detached' });
      await page.evaluate(() => window.show('repo'));
      await cells.last().waitFor();
      assert.equal(await cells.count(), 365);
      assert.match(await page.locator('strong').textContent(), /^10 commits$/);
      const layout = await cells.evaluateAll((nodes) => ({
        rows: new Set(nodes.map((n) => n.getBoundingClientRect().top)).size,
        columns: new Set(nodes.map((n) => n.getBoundingClientRect().left)).size,
        colors: new Set(nodes.map((n) => getComputedStyle(n).backgroundColor)).size,
        fits:
          document.documentElement.scrollWidth <= innerWidth &&
          nodes.at(-1).getBoundingClientRect().right <= innerWidth,
      }));
      assert.deepEqual(layout, { rows: 7, columns: 53, colors: 3, fits: true });
      await cells.last().press('ArrowUp');
      assert.match(await page.locator('header span').textContent(), /Feb 29, 2024 · 1 commit UTC/);
      console.log(width, height, mode, layout);
    }
  }
  await page.evaluate(() => window.show('pending'));
  await page.waitForFunction(() => !!window.finish);
  assert.equal(await cells.count(), 0);
  await page.evaluate(() => window.show('empty'));
  await cells.last().waitFor();
  await page.evaluate(() =>
    window.finish({ activity: { today: '2024-03-01', counts: { '2024-03-01': 99 } } }),
  );
  assert.equal(await page.locator('strong').textContent(), '0 commits');
  await page.evaluate(() => window.show('error'));
  await cells.first().waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
