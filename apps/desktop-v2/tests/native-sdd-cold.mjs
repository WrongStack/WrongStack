import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Exercise the real debug WebView against a fresh Vite cache. A listening port
// alone doesn't mean the initial dependency scan or module transforms are done.
const app = fileURLToPath(new URL('../', import.meta.url));
const temp = join(app, '../../.temp_files');
await mkdir(temp, { recursive: true });
const cacheDir = await mkdtemp(join(temp, 'desktop-sdd-vite-'));
let server;
try {
  server = await createServer({
    root: app,
    cacheDir,
    server: {
      host: '127.0.0.1',
      port: 1420,
      strictPort: true,
      warmup: { clientFiles: ['./src/main.tsx', './src/App.tsx', './src/Sidebar.tsx'] },
    },
  });
  await server.listen();
  await server.transformRequest('/src/main.tsx');
  await server.environments.client.waitForRequestsIdle();
  const smoke = Bun.spawn([process.execPath, 'tests/native-smoke.mjs', '--sdd'], {
    cwd: app,
    stdout: 'inherit',
    stderr: 'inherit',
  });
  process.exitCode = await smoke.exited;
} finally {
  try {
    await server?.close();
  } finally {
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  }
}
