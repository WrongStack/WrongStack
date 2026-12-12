import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Run with Bun and a built Windows session host. An optional argument selects the executable.
assert.equal(process.platform, 'win32');
const executable = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(
      new URL('../src-tauri/target/debug/wrongstack-desktop-native.exe', import.meta.url),
    );
const temp = resolve(tmpdir());
const fixture = await mkdtemp(join(temp, 'wrongstack-engine-start-'));
const data = join(fixture, 'desktop');
const project = join(fixture, 'project');
const entry = join(fixture, 'engine.ts');
const starts = join(fixture, 'engine-starts.log');
await writeFile(starts, '');
const launches = async () => (await readFile(starts, 'utf8')).split('\n').filter(Boolean);
await mkdir(data);
await mkdir(project);
const bin = join(data, 'hosts', crypto.randomUUID());
await mkdir(bin, { recursive: true });
const staged = join(bin, 'wrongstack-session-host.exe');
const helper = join(bin, 'wrongstack-engine.exe');
await copyFile(executable, staged);
await copyFile(join(process.env.SystemRoot, 'System32', 'PING.EXE'), helper);
await writeFile(
  entry,
  `import { appendFileSync, existsSync } from 'node:fs';
  const spare = process.env.WRONGSTACK_DESKTOP_SPARE_CLAIM;
  appendFileSync(process.env.QA_STARTS, process.pid + '\\n');
  setInterval(() => {
    if (existsSync(process.env.WRONGSTACK_DESKTOP_STOP_FILE)) {
      if (spare || process.cwd().endsWith('profile-context')) process.exit(0);
    }
    try { process.kill(Number(process.env.WRONGSTACK_DESKTOP_HOST_PID), 0); }
    catch { process.exit(0); }
  }, 100);`,
);
// The host sees the OS release this lock even when the UI exits abruptly.
const desktop = spawn(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    [
      '$lease = [IO.File]::Open($env:QA_LEASE, "OpenOrCreate", "ReadWrite", "ReadWrite")',
      '$lease.Lock(0, 1)',
      '[Console]::WriteLine("ready")',
      '[Console]::ReadLine() | Out-Null',
      '$lease.Dispose()',
    ].join('; '),
  ],
  {
    env: { ...process.env, QA_LEASE: join(data, 'desktop.lock') },
    windowsHide: true,
    timeout: 60000,
  },
);
const released = once(desktop, 'exit');
async function releaseDesktop() {
  if (!desktop.stdin.writableEnded) desktop.stdin.end('close\n');
  await released;
}
assert.equal(String((await once(desktop.stdout, 'data'))[0]).trim(), 'ready');
const host = spawn(staged, ['--session-host'], {
  env: {
    ...process.env,
    QA_STARTS: starts,
    WRONGSTACK_DESKTOP_DATA: data,
    WRONGSTACK_DESKTOP_BUN: process.execPath,
    WRONGSTACK_DESKTOP_ENTRY: entry,
  },
  stdio: 'ignore',
  windowsHide: true,
});
const exited = once(host, 'exit');
const daemon = spawn(helper, ['-n', '60', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' });
const daemonExited = once(daemon, 'exit');
const engineName = basename(process.execPath);
const children = () =>
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `(Get-CimInstance Win32_Process -Filter 'ParentProcessId=${host.pid}' | Where-Object Name -eq $env:QA_ENGINE_IMAGE).ProcessId`,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
      env: { ...process.env, QA_ENGINE_IMAGE: engineName },
    },
  ).trim();

try {
  const endpointFile = join(data, 'host.json');
  const deadline = Date.now() + 10000;
  let endpoint;
  while (!endpoint && Date.now() < deadline) {
    await Bun.sleep(50);
    endpoint = await readFile(endpointFile, 'utf8')
      .then(JSON.parse)
      .catch(() => null);
  }
  assert.equal(endpoint?.pid, host.pid, 'The dedicated host owns the fixture endpoint');
  const rpc = (method, params) =>
    new Promise((resolveReply, reject) => {
      const socket = createConnection({ host: '127.0.0.1', port: endpoint.port });
      let pending = '';
      socket.setTimeout(5000, () => socket.destroy(Error('Fixture RPC timed out')));
      socket.once('error', reject);
      socket.once('connect', () => {
        socket.write(`${JSON.stringify({ token: endpoint.token, method, params })}\n`);
      });
      socket.on('data', (chunk) => {
        pending += chunk;
        if (!pending.includes('\n')) return;
        socket.end();
        const reply = JSON.parse(pending);
        if (reply.error) reject(Error(reply.error));
        else resolveReply(reply.result);
      });
    });

  const { id: projectId } = await rpc('project.register', { root: project });
  const logs = join(data, 'transcripts');
  const savedLogs = join(data, 'original-transcripts');
  await rename(logs, savedLogs);
  await writeFile(logs, 'The fixture blocks creation of the engine log files.');
  assert.equal((await rpc('project.open', { projectId })).status, 'error');
  assert.equal(children(), '', 'A failed log setup must not launch an engine');

  await rename(logs, join(data, 'blocked-transcripts'));
  await rename(savedLogs, logs);
  assert.equal((await rpc('project.open', { projectId, retry: true })).status, 'starting');
  assert.match(
    children(),
    /^\d+$/,
    'The same project starts exactly one engine after log recovery',
  );
  // A conversation schedules a spare refill after 30 s, beyond the first shutdown sweep.
  const conversation = await rpc('session.open', { projectId, kind: 'agent' });
  assert.equal(conversation.status, 'starting');
  assert.equal((await rpc('profile.open', {})).status, 'starting');
  // Capture all initial starts before releasing the lease, including engines still booting.
  const readyBy = Date.now() + 5000;
  while ((await launches()).length < 3 && Date.now() < readyBy) await Bun.sleep(50);
  const initial = await launches();
  assert.equal(new Set(initial).size, 3, 'Project, conversation and profile engines started');
  assert.equal(initial.length, 3);
  assert.equal(daemon.exitCode, null, 'Helpers must stay alive with a desktop attached');
  // The profile exits gracefully; the project ignores stop requests during boot.
  const closed = Date.now();
  await releaseDesktop();
  const waitIdle = async (method, deadline) => {
    while (Date.now() - closed < deadline) {
      if ((await rpc(method, { projectId })).status === 'idle') return Date.now() - closed;
      await Bun.sleep(100);
    }
    assert.fail(method + ' never became idle');
  };
  const graceful = await waitIdle('profile.status', 6000);
  const forced = await waitIdle('project.status', 16000);
  while (daemon.exitCode === null && Date.now() - closed < 19000) await Bun.sleep(100);
  assert.notEqual(daemon.exitCode, null, 'Private helper must not outlive the engines');
  assert.equal(children(), '', 'The last desktop exit must stop even an unresponsive boot');
  // Cross the 30 s refill deadline. The append-only log catches even a short-lived restart
  // that the watcher stops between process samples.
  await Bun.sleep(Math.max(0, closed + 40000 - Date.now()));
  assert.equal(children(), '', 'No engine should be running after the refill deadline');
  assert.deepEqual(await launches(), initial, 'No engine may restart after the last desktop exits');
  assert.equal((await rpc('ping', {})).pid, host.pid, 'The terminal host stays available');
  console.log(
    `PASS: retry, profile ${graceful}ms, stuck project ${forced}ms, helper exited, zero restarts`,
  );
} finally {
  host.kill();
  if (daemon.exitCode === null) daemon.kill();
  await Promise.all([exited, daemonExited]);
  await releaseDesktop();
  const deadline = Date.now() + 5000;
  while (children() && Date.now() < deadline) await Bun.sleep(100);
  if (dirname(fixture) === temp) {
    await rm(fixture, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
  }
}
