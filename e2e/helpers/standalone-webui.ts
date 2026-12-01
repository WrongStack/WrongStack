import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { test as base, expect, type Page, type WebSocket } from '@playwright/test';
import { DefaultSessionStore } from '@wrongstack/core/storage';
import { buildChildEnv, resolveWstackPaths } from '@wrongstack/core/utils';

const repo = path.resolve(import.meta.dirname, '../..');
const entry = pathToFileURL(path.join(repo, 'packages/webui-server/dist/index.js')).href;
const distDir = path.join(repo, 'packages/webui/dist');
const providerId = 'e2e-local';
const modelId = 'e2e-local-model';

type SessionSeed = {
  id: string;
  title: string;
  provider?: string;
  model?: string;
  prompts: string[];
};

interface StandaloneWebUI {
  sessionsDir: string;
  seedSessions(seeds: SessionSeed[]): Promise<void>;
  start(provider?: { id: string; models: string[]; baseUrl: string }): Promise<string>;
  open(page: Page, origin: string): Promise<void>;
}

export const test = base.extend<{ webui: StandaloneWebUI }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires an object-destructured fixture argument.
  webui: async ({}, use, info) => {
    const tempRoot = path.resolve(tmpdir());
    const root = await mkdtemp(path.join(tempRoot, 'ws-e2e-'));
    const projectRoot = path.join(root, 'project');
    const userHome = path.join(root, 'home');
    const globalRoot = path.join(userHome, '.wrongstack');
    const paths = resolveWstackPaths({ projectRoot, userHome });
    const token = randomUUID();
    const options = {
      wsHost: '127.0.0.1',
      httpPort: 20_000 + Math.floor(Math.random() * 20_000),
      requireToken: true,
      accessToken: token,
      useCwdAsProjectRoot: true,
      distDir,
    };

    await mkdir(projectRoot, { recursive: true });
    await mkdir(path.dirname(paths.profileConfig('default')), { recursive: true });
    await writeFile(paths.globalConfig, JSON.stringify({ version: 1, activeProfile: 'default' }));

    let child: ReturnType<typeof spawn> | undefined;
    let output = '';
    try {
      await use({
        sessionsDir: paths.projectSessions,
        async seedSessions(seeds) {
          const store = new DefaultSessionStore({ dir: paths.projectSessions, projectRoot });
          try {
            for (const { id, title, provider = providerId, model = modelId, prompts } of seeds) {
              const writer = await store.create({ id, title, provider, model });
              try {
                for (const content of prompts) {
                  await writer.append({
                    type: 'user_input',
                    ts: new Date().toISOString(),
                    content,
                  });
                }
              } finally {
                await writer.close();
              }
            }
          } finally {
            await store.dispose();
          }
        },
        async start(
          { id, models, baseUrl } = {
            id: providerId,
            models: [modelId],
            baseUrl: 'http://127.0.0.1:9/v1',
          },
        ) {
          if (child) throw new Error('Standalone WebUI was already started for this test');
          await writeFile(
            paths.profileConfig('default'),
            JSON.stringify({
              version: 1,
              provider: id,
              model: models[0],
              uiLocale: 'en',
              providers: {
                [id]: {
                  type: id,
                  family: 'openai-compatible',
                  baseUrl,
                  models,
                  apiKeys: [{ label: 'fixture', apiKey: 'fixture-key' }],
                  activeKey: 'fixture',
                },
              },
              features: {
                mcp: false,
                plugins: false,
                memory: false,
                modelsRegistry: false,
                skills: false,
              },
            }),
          );
          const source = `import { startWebUI } from ${JSON.stringify(entry)};
process.on('message', (message) => { if (message === 'stop') process.emit('SIGTERM'); });
await startWebUI(${JSON.stringify(options)});`;
          const server = spawn(process.execPath, ['--input-type=module', '-e', source], {
            cwd: projectRoot,
            env: buildChildEnv({
              extra: {
                HOME: userHome,
                USERPROFILE: userHome,
                WRONGSTACK_HOME: globalRoot,
                NO_COLOR: '1',
                WEBUI_STRICT_PORT: '0',
                WRONGSTACK_CHRONICLE_SERVER: '0',
                WRONGSTACK_INDEX_SERVER: '0',
                WRONGSTACK_KANBAN_SERVER: '0',
                WRONGSTACK_SAGE_INLINE: '1',
                WRONGSTACK_MAILBOX_SERVER_IDLE_MS: '1500',
                WRONGSTACK_SESSION_CATALOG_IDLE_MS: '10000',
              },
            }),
            stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
            windowsHide: true,
          });
          child = server;
          const append = (chunk: Buffer | Error) => {
            output = (output + String(chunk)).slice(-40_000);
          };
          server.stdout?.on('data', append);
          server.stderr?.on('data', append);
          server.on('error', append);
          let origin: string | undefined;
          await expect
            .poll(
              async () => {
                if (server.exitCode !== null || server.signalCode !== null || !server.pid) {
                  throw new Error(
                    `Standalone WebUI exited during startup (code ${server.exitCode}, signal ${server.signalCode})\n${output}`,
                  );
                }
                origin ??= /\[WebUI\] HTTP server listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(
                  output,
                )?.[1];
                if (!origin) return false;
                return fetch(origin, {
                  headers: { 'x-ws-token': token },
                  signal: AbortSignal.timeout(1_000),
                }).then(
                  (response) => response.ok,
                  () => false,
                );
              },
              { timeout: 45_000, message: 'Isolated standalone WebUI is ready' },
            )
            .toBe(true);
          if (!origin) throw new Error('Standalone WebUI did not announce its address');
          return origin;
        },
        async open(page, origin) {
          let sessionStarted = false;
          const observe = (socket: WebSocket) => {
            socket.on('framereceived', ({ payload }) => {
              try {
                const message = JSON.parse(String(payload)) as {
                  type?: string;
                  payload?: { sessionId?: string };
                };
                if (message.type === 'session.start' && message.payload?.sessionId) {
                  sessionStarted = true;
                }
              } catch {
                // Ignore non-JSON frames.
              }
            });
          };
          page.on('websocket', observe);
          try {
            await page.goto(`${origin}/?token=${encodeURIComponent(token)}`);
            await expect
              .poll(() => sessionStarted, {
                message: 'Initial session start received',
                timeout: 20_000,
              })
              .toBe(true);
            await expect(
              page
                .getByRole('tablist', { name: 'Open session tabs' })
                .getByRole('tab', { selected: true }),
            ).toBeVisible();
          } finally {
            page.off('websocket', observe);
          }
        },
      });
    } finally {
      if (child?.pid && child.exitCode === null && child.signalCode === null) {
        const server = child;
        const exit = new Promise<void>((resolve) => server.once('exit', () => resolve()));
        server.send('stop', () => {});
        const stopDeadline = new AbortController();
        try {
          await Promise.race([exit, sleep(5_000, undefined, { signal: stopDeadline.signal })]);
          if (server.exitCode === null && server.signalCode === null) {
            server.kill('SIGKILL');
            await Promise.race([exit, sleep(2_000, undefined, { signal: stopDeadline.signal })]);
          }
        } finally {
          stopDeadline.abort();
        }
      }
      if (info.status !== info.expectedStatus && output) {
        await info.attach('standalone-webui.log', {
          body: output.replaceAll(token, '[token]'),
          contentType: 'text/plain',
        });
      }
      if (
        path.dirname(path.resolve(root)) === tempRoot &&
        path.basename(root).startsWith('ws-e2e-')
      ) {
        // Detached project services close their SQLite handles after their last client exits.
        await expect
          .poll(
            async () => {
              try {
                await rm(root, { recursive: true, force: true });
                return true;
              } catch (error) {
                const code = (error as NodeJS.ErrnoException).code;
                if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') throw error;
                return false;
              }
            },
            { message: `Release fixture directory ${root}`, timeout: 15_000 },
          )
          .toBe(true);
      }
    }
  },
});
