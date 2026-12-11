import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { createServer, transformWithOxc } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = `
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {SessionComposer} from '/src/SessionComposer.tsx';
import {LoomChatPanel, useLoomChatReview} from '/src/LoomChatPanel.tsx';
import {backendStream} from '/src/engine-stream.ts';
import {emptyEngineState} from '/src/engine-state.ts';
import '/src/styles.css'; import '/src/chat.css'; import '/src/controls.css';
const state={...emptyEngineState, sessionId:'session-test', connected:true, synced:true, hydrating:false, needsSetup:false};
const stream=backendStream('engine','session-test');
let listener;
stream.listen=(receive)=>{listener=receive;return ()=>{listener=undefined;};};
stream.send=async (type,payload)=>{
 if(type==='loom.state.get') queueMicrotask(()=>listener?.({type:'loom.state',payload:{...payload, available:true, library:[], runs:[], approvals:[]}}));
};
function Fixture(){
 const [draft,setDraft]=useState(''), [sent,setSent]=useState('');
 const loom=useLoomChatReview({id:'session-test',projectId:'test',scopeKey:'workdir',state,active:true,navigate:()=>{}});
 return <main style={{position:'absolute',insetInline:0,bottom:0}}><output data-testid="sent">{sent}</output>
 <LoomChatPanel {...loom.panel} onError={(error)=>{throw error;}} />
 <SessionComposer state={state} send={async (type,payload)=>{if(type==='user_message')setSent(payload.content);}}
 command={async ()=>({})} draft={draft} mode="btw" onModeChange={()=>{}} draftConflict={false}
 validateDraft={async()=>true} onDraftChange={async(text)=>{setDraft(text);return true;}}
 onSettings={()=>{}} projectId="test" projectRoot="C:/test" references={[]} attachments={[]}
 onAttachmentsChange={async()=>true} onReferencesChange={async()=>true} onNavigate={loom.navigate}/>
 </main>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);`;
const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  server: { host: '127.0.0.1', port: 0 },
  plugins: [
    {
      name: 'workflow-tags-browser-fixture',
      resolveId(id) {
        if (id === 'virtual:workflow-tags') return '\0workflow-tags.tsx';
      },
      async load(id) {
        if (id === '\0workflow-tags.tsx')
          return (await transformWithOxc(source, 'fixture.tsx', { jsx: { runtime: 'automatic' } }))
            .code;
      },
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url !== '/__workflow-tags') return next();
          res.setHeader('Content-Type', 'text/html');
          res.end(
            await server.transformIndexHtml(
              req.url,
              '<div id="root"></div><script type="module" src="/@id/virtual:workflow-tags"></script>',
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
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 760 } });
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto(server.resolvedUrls.local[0] + '__workflow-tags', {
      waitUntil: 'domcontentloaded',
      timeout: 45_000,
    });
    for (const tag of [':subagents:', ':solo:', ':plan:', ':kanban:']) {
      await page.locator('.composer-options > summary').click();
      const item = page.getByRole('button', { name: tag, exact: true });
      assert.equal(await item.getAttribute('aria-pressed'), 'false');
      await item.click();
      if (tag === ':subagents:') await page.keyboard.type('Check the importer.');
    }
    assert.equal(
      await page.locator('textarea').inputValue(),
      'Check the importer.\n\n:solo: :plan: :kanban:',
    );
    await page.locator('.composer-send').click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="sent"]').textContent ===
        'Check the importer.\n\n:solo: :plan: :kanban:',
    );

    const textarea = page.locator('textarea');
    await textarea.fill('Check typed tags. :pla');
    await page.getByRole('option', { name: ':plan:' }).waitFor();
    await textarea.press('Tab');
    await page.keyboard.type(':ka');
    await page.getByRole('option', { name: ':kanban:' }).click();
    assert.equal(await textarea.inputValue(), 'Check typed tags.\n\n:plan: :kanban: ');
    await page.locator('.composer-send').click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="sent"]').textContent ===
        'Check typed tags.\n\n:plan: :kanban:',
    );

    await textarea.fill('Check complete tags. :subagents: :solo: :plan:');
    await page.locator('.composer-send').click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="sent"]').textContent ===
        'Check complete tags.\n\n:solo: :plan:',
    );
    const composer = page.locator('.native-composer');
    await expect(page.getByRole('button', { name: 'Run Loom pipeline' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Loom activity' })).toHaveCount(0);
    const before = await composer.boundingBox();
    await textarea.fill('/loom run');
    await page.locator('.composer-send').click();
    const review = page.getByRole('dialog', { name: 'Review Loom run' });
    await expect(review.getByText(/No trusted pipelines/)).toBeVisible();
    await expect(review.getByRole('combobox', { name: 'Pipeline' })).toBeFocused();
    const bounds = await review.boundingBox();
    assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
    assert.equal((await composer.boundingBox()).y, before.y);
    assert.notEqual(
      await review.evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgba(0, 0, 0, 0)',
    );
    await page.keyboard.press('Escape');
    await expect(review).toHaveCount(0);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Desktop workflow tags passed at ${width}px`);
  }
} finally {
  await browser?.close();
  await server.close();
}
