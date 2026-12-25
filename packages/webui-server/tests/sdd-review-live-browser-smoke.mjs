// A person answers SDD tasks that no check could judge, in the real WebUI on a
// real server with real worktrees. Only the model is a fixture. Needs the built
// packages: bun packages/webui-server/tests/sdd-review-live-browser-smoke.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { TaskTracker } from '@wrongstack/core/tasking';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { TaskGraphStore } from '@wrongstack/sdd';
import { WebSocket } from 'ws';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wrongstack-sdd-review-'));
const home = path.join(root, 'home');
const project = path.join(root, 'project');
const token = 'fixture-live-token';
const NOTE = 'use the shared parser';
const listen = (server) =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });

/** What each worker was told. The judge stays unclear until `clear` is set. */
const directives = [];
let clear = false;
const model = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  if (!req.url.includes('chat/completions')) return res.end('{"data":[{"id":"fake-model"}]}');
  const { messages } = JSON.parse(body);
  const text = messages
    .map(({ content }) =>
      typeof content === 'string' ? content : (content ?? []).map((part) => part.text).join(' '),
    )
    .join('\n');
  const send = (delta, finish_reason = null) =>
    res.write(
      `data: ${JSON.stringify({
        id: 'x',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'fake-model',
        choices: [{ index: 0, delta, finish_reason }],
      })}\n\n`,
    );
  res.setHeader('content-type', 'text/event-stream');
  const file = /FILE=(\S+)/.exec(text)?.[1];
  if (text.includes('strict acceptance reviewer')) {
    send({ role: 'assistant', content: clear ? 'VERDICT: PASS' : 'hard to say' });
    send({}, 'stop');
  } else if (
    file &&
    text.includes('SDD PARALLEL EXECUTION') &&
    !messages.some((message) => message.role === 'tool')
  ) {
    directives.push(text);
    const args = JSON.stringify({ path: file, content: `attempt ${directives.length}\n` });
    const call = {
      index: 0,
      id: 'c1',
      type: 'function',
      function: { name: 'write', arguments: args },
    };
    send({ role: 'assistant', tool_calls: [call] });
    send({}, 'tool_calls');
  } else {
    send({ role: 'assistant', content: 'Finished. <nextsteps-complete/>' });
    send({}, 'stop');
  }
  res.end('data: [DONE]\n\n');
});

let server;
let browser;
let socket;
let page;
let output = '';
try {
  const modelPort = await listen(model);
  const profile = path.join(home, 'profiles/default/config.json');
  await fs.mkdir(path.dirname(profile), { recursive: true });
  await fs.mkdir(project);
  await fs.writeFile(
    path.join(home, 'config.json'),
    JSON.stringify({ version: 1, activeProfile: 'default' }),
  );
  await fs.writeFile(
    profile,
    JSON.stringify({
      version: 1,
      provider: 'fake',
      model: 'fake-model',
      uiLocale: 'en',
      features: { modelsRegistry: false, memory: false, mcp: false, plugins: false, skills: false },
      providers: {
        fake: {
          type: 'openai-compatible',
          family: 'openai-compatible',
          baseUrl: `http://127.0.0.1:${modelPort}/v1`,
          apiKey: 'fixture-key',
          models: ['fake-model'],
        },
      },
    }),
  );
  await fs.writeFile(path.join(project, 'readme.md'), 'fixture\n');
  const git = (...args) =>
    execFileSync('git', args, { cwd: project, windowsHide: true, stdio: 'ignore' });
  git('init', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.test');
  git('add', '.');
  git('commit', '--no-verify', '-m', 'base');

  process.env.WRONGSTACK_HOME = home;
  const paths = resolveWstackPaths({ projectRoot: project });
  const tracker = new TaskTracker({
    store: new TaskGraphStore({ baseDir: paths.projectTaskGraphs }),
  });
  const graph = await tracker.createGraph('spec-review', 'Review fixture');
  for (const title of ['Parser', 'Printer'])
    tracker.addNode({
      title,
      description: `FILE=${title}.txt\n\n**Acceptance Criteria:**\n- the file exists`,
      type: 'feature',
      priority: 'medium',
      status: 'pending',
    });
  await tracker.flushPersistence();

  const reservation = net.createServer();
  const port = await listen(reservation);
  await new Promise((resolve) => reservation.close(resolve));
  const entry = pathToFileURL(path.join(repo, 'packages/webui-server/dist/index.js')).href;
  server = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { startWebUI } from ${JSON.stringify(entry)};
await startWebUI({httpPort:${port},wsHost:'127.0.0.1',accessToken:'${token}',distDir:${JSON.stringify(path.join(repo, 'packages/webui/dist'))},surface:'webui',open:false});`,
    ],
    {
      cwd: project,
      env: { ...process.env, WRONGSTACK_KANBAN_SERVER_IDLE_MS: '1000' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  for (const stream of [server.stdout, server.stderr])
    stream.on('data', (chunk) => {
      output = (output + chunk).slice(-8000);
    });
  await expect
    .poll(
      () => {
        if (server.exitCode !== null) throw new Error(`Backend exited: ${output}`);
        return fetch(`http://127.0.0.1:${port}`).then(
          (response) => response.ok,
          () => false,
        );
      },
      { timeout: 120_000 },
    )
    .toBe(true);

  let board;
  socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
  socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    if (message.type === 'sdd.board.snapshot' && message.payload)
      board = message.payload.snapshot ?? message.payload;
  });
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  const run = { graphId: graph.id, parallelSlots: 2 };
  socket.send(JSON.stringify({ type: 'sdd.run.from_graph', payload: run }));
  const status = (title) => board?.tasks.find((task) => task.title === title)?.status;
  await expect.poll(() => board?.status, { timeout: 180_000 }).toBe('review');
  assert.equal(directives.length, 2, 'both tasks finish with one attempt each');
  const firstRun = board.runId;

  browser = await chromium.launch({ headless: true });
  page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/?token=${token}`);
  await page.getByTestId('activity-bar-tools-launcher').click();
  await page.getByText('SDD', { exact: true }).last().click();
  await page.locator('#sdd-hub-tab-board').click();
  const hub = page.locator('#sdd-hub-panel-board');
  await hub.getByRole('button', { name: 'Kanban', exact: true }).last().click();
  const panel = page.getByTestId('sdd-task-panel');
  const open = (title) => hub.getByText(title, { exact: true }).first().click();

  // The run has ended, so the server itself has to apply the answer.
  await open('Parser');
  const review = panel.getByRole('region', { name: 'Waiting for your review' });
  await expect(review.getByText(/could not be judged/)).toBeVisible();
  await expect(review.getByText(/code that is already merged stays/)).toBeVisible();
  await panel.getByRole('button', { name: 'Accept' }).click();
  await expect(panel.getByRole('button', { name: 'Accept' })).toHaveCount(0);
  await expect.poll(() => status('Parser')).toBe('completed');
  assert.equal(board.status, 'review', 'the plan is not finished while a task waits');

  await panel.getByTitle('Back to activity').click();
  await open('Printer');
  await panel.getByRole('button', { name: 'Send back' }).click();
  await panel.getByLabel('What should change? (optional)').fill(NOTE);
  await panel.getByRole('button', { name: 'Send back' }).click();
  await expect(panel.getByText(NOTE, { exact: true })).toBeVisible();
  await expect.poll(() => status('Printer')).toBe('pending');

  clear = true;
  const again = hub.getByRole('button', { name: 'Run again' });
  await again.click();
  await expect
    .poll(() => board.runId !== firstRun && board.status, { timeout: 180_000 })
    .toBe('completed');
  await expect(again).toHaveCount(0);
  assert.equal(directives.length, 3, 'only the task that was sent back runs again');
  assert.ok(directives[2].includes(NOTE));
  assert.match(directives[2], /already merged/);
  assert.deepEqual(errors, []);
  console.log('SDD review: accept, send back with a note and run again work in the WebUI.');
} catch (error) {
  await page?.screenshot({ path: path.join(root, 'failure.png') }).catch(() => {});
  console.error(`${output}\nScreenshot, if any: ${root}`);
  throw error;
} finally {
  socket?.terminate();
  await browser?.close();
  if (server && server.exitCode === null) {
    const closed = new Promise((resolve) => server.once('close', resolve));
    if (process.platform === 'win32')
      execFileSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    else server.kill('SIGTERM');
    await closed;
  }
  model.closeAllConnections();
  model.close();
}
await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
