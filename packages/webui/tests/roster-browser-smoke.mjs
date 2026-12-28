import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import {
  AGENT_CATALOG,
  requiredProfileSkills,
  rosterPlacement,
} from '../../agent-catalog/dist/index.js';

// Exercise the real components without starting a session or submitting a task.
const catalog = Object.entries(AGENT_CATALOG).map(([role, def]) => ({
  role,
  name: def.config.name,
  summary: def.capability.summary,
  budget: def.budget,
  tools: def.config.tools.length,
  placement: rosterPlacement(role),
  requiredSkills: requiredProfileSkills(role),
  dispatchMode: rosterPlacement(role) === 'essential' ? 'automatic' : 'explicit',
  systemProtected: true,
}));
const browser = await chromium.launch();
try {
  for (const desktop of [false, true]) {
    const root = path.resolve(import.meta.dirname, desktop ? '../../../apps/desktop-v2' : '..');
    const source = `import React from 'react';import {createRoot} from 'react-dom/client';
  const catalog=${JSON.stringify(catalog)};
  const mount=createRoot(document.getElementById('root'));
  ${
    desktop
      ? `import '/src/styles.css';import '/src/brand-tokens.css';import '/src/appearance.css';import '/src/controls.css';import '/src/square-corners.css';
  import {ProjectAgentRoster} from '/src/ProjectAgentRoster.tsx';
  mount.render(React.createElement(ProjectAgentRoster,{command:async type=>type==='agent-roster.list'?{catalog}: {},projectId:'test',projectName:'test',events:{},sessions:[]}));`
      : `import '/src/index.css';import {RosterCatalogTab} from '/src/components/AgentRosterCatalogTab.tsx';mount.render(React.createElement(RosterCatalogTab,{catalog,customStats:[]}));`
  }`;
    const bundled = desktop
      ? await (await import('esbuild')).build({
          stdin: { contents: source.replaceAll("'/src/", "'./src/"), resolveDir: root },
          absWorkingDir: root,
          bundle: true,
          write: false,
          outfile: 'fixture.js',
          format: 'esm',
          jsx: 'automatic',
          define: { 'import.meta.env.DEV': 'false', 'process.env.NODE_ENV': '"production"' },
          alias: {
            '@wrongstack/project-surfaces': path.resolve(
              root,
              '../../packages/project-surfaces/src',
            ),
            '@wrongstack/loom/edit': path.resolve(root, '../../packages/loom/src/edit/index.ts'),
          },
          loader: { '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
        })
      : null;
    const { createServer } = await import(
      pathToFileURL(createRequire(path.join(root, 'package.json')).resolve('vite')).href
    );
    const server = await createServer({
      root,
      ...(desktop ? { configFile: false, optimizeDeps: { noDiscovery: true } } : {}),
      server: { host: '127.0.0.1', port: 0, watch: null, open: false, strictPort: false },
      logLevel: 'error',
      plugins: [
        {
          name: 'roster-smoke',
          resolveId(id) {
            if (id === 'virtual:roster-smoke') return id;
          },
          load(id) {
            if (id === 'virtual:roster-smoke') return source;
          },
          configureServer(dev) {
            if (bundled) {
              for (const output of bundled.outputFiles) {
                dev.middlewares.use('/' + path.basename(output.path), (_req, res) => {
                  res.setHeader(
                    'content-type',
                    output.path.endsWith('.css') ? 'text/css' : 'text/javascript',
                  );
                  res.end(output.contents);
                });
              }
              dev.middlewares.use('/__roster', (_req, res) => {
                res.setHeader('content-type', 'text/html');
                res.end(
                  '<!doctype html><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script type="module" src="/fixture.js"></script>',
                );
              });
              return;
            }
            dev.middlewares.use('/__roster', async (_req, res) => {
              res.setHeader('content-type', 'text/html');
              res.end(
                await dev.transformIndexHtml(
                  '/__roster',
                  '<!doctype html><html><head></head><body><div id="root" style="height:100vh;display:flex;flex-direction:column"></div><script type="module" src="/@id/virtual:roster-smoke"></script></body></html>',
                ),
              );
            });
          },
        },
      ],
    });
    try {
      await server.listen();
      const port = server.httpServer.address().port;
      const page = await browser.newPage();
      page.setDefaultTimeout(15000);
      const pending = new Set();
      page.on('request', (r) => pending.add(r));
      page.on('requestfinished', (r) => pending.delete(r));
      page.on('requestfailed', (r) => pending.delete(r));
      page.on('console', (m) => {
        if (m.type() === 'error') console.log(m.text().slice(0, 120));
      });
      page.on('response', (r) => {
        if (r.status() >= 400) console.error(r.status(), new URL(r.url()).pathname);
      });
      const errors = [];
      page.on('pageerror', (err) => {
        errors.push(err.message);
        console.error(err.message);
      });
      await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
      await page.goto(`http://127.0.0.1:${port}/__roster`, { waitUntil: 'commit' });
      const select = page.getByRole('combobox', { name: /Activation/ });
      try {
        await select.selectOption('specialists');
      } catch (err) {
        console.log(
          ((await page.locator('body').textContent()) ?? '').slice(0, 300),
          pending.size,
          [...pending].slice(0, 4).map((r) => new URL(r.url()).pathname),
          await page.locator('select').count(),
        );
        throw err;
      }
      assert.match((await select.textContent()) ?? '', /On-demand \(59\)/);
      const input = page.locator(desktop ? '.roster-catalog input' : 'input').first();
      await input.fill('not-a-skill-xyz');
      assert.equal(
        await page.locator(desktop ? '.roster-catalog-card' : 'button[aria-expanded]').count(),
        0,
      );
      await input.fill('  KOTLIN-ANDROID  ');
      const item = page.locator(desktop ? '.roster-catalog-card' : 'button[aria-expanded]');
      assert.equal(await item.count(), 1, 'Pasted skill names should ignore case and whitespace');
      await item.press('Enter');
      const copy = page.getByRole('button', { name: /Copy \/delegate/ });
      await copy.waitFor();
      // Keep the command inside the fixture, never the operator's clipboard.
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (text) => {
              document.body.dataset.copied = text;
            },
          },
        });
      });
      await copy.press('Enter');
      assert.equal(
        await page.locator('body').getAttribute('data-copied'),
        '/delegate --role=android ',
      );
      for (const theme of ['light', 'dark'])
        for (const [width, height] of [
          [1440, 900],
          [390, 800],
          [1280, 480],
        ]) {
          await page.setViewportSize({ width, height });
          await page.evaluate((t) => {
            document.documentElement.className = t;
            document.documentElement.dataset.theme = t;
          }, theme);
          await copy.focus();
          assert.ok(await copy.evaluate((el) => el === document.activeElement));
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            `overflow ${width}`,
          );
        }
      console.log(
        desktop ? 'Desktop' : 'WebUI',
        'filter, empty, keyboard, copy focus, overflow OK',
      );
      assert.deepEqual(errors, []);
      await page.close();
    } finally {
      await server.close();
    }
  }
} finally {
  await browser.close();
}
