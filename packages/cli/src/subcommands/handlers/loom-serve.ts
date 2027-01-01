import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { SubcommandDeps } from '../contracts.js';
import {
  allowFlag,
  armedStore,
  createEngine,
  describeEvent,
  type LoomSetup,
  loadLoom,
  UsageError,
} from './loom-host.js';
import { cronPort, kanbanPort } from './loom-kanban.js';

/** A stop request for the serve of a project: `{ at }`, written by `serve --stop`. */
export function serveControlFile(stateRoot: string): string {
  return path.join(stateRoot, 'serve-control.json');
}

/** The serve holding this project's scheduler lease, if it is alive. */
export async function serveOwner(stateRoot: string): Promise<{ pid: number } | null> {
  const L = await loadLoom();
  const owner = await L.readLeaseOwner(path.join(stateRoot, '.scheduler.lock')).catch(() => null);
  return owner && L.isProcessAlive(owner.pid) ? { pid: owner.pid } : null;
}

async function stopServe(setup: LoomSetup, write: (line: string) => void): Promise<number> {
  const owner = await serveOwner(setup.stateRoot);
  if (!owner) {
    write('loom serve is not running in this project.');
    return 0;
  }
  const file = serveControlFile(setup.stateRoot);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, JSON.stringify({ at: Date.now(), pid: owner.pid }), 'utf8');
  for (let waited = 0; waited < 15_000; waited += 250) {
    if (!(await serveOwner(setup.stateRoot))) {
      write(`Stopped loom serve (pid ${owner.pid}).`);
      return 0;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  write(`Asked loom serve (pid ${owner.pid}) to stop; it has not stopped yet.`);
  return 1;
}

/**
 * `wstack loom serve [--port N]`: run this project's armed triggers until
 * Ctrl+C or `wstack loom serve --stop`. One serve per project (scheduler
 * lease); webhooks listen on 127.0.0.1 only, and only when --port is given.
 */
export async function serveCommand(deps: SubcommandDeps, setup: LoomSetup): Promise<number> {
  const L = await loadLoom();
  const flags = deps.flags ?? {};
  const write = (line: string) => deps.renderer.write(`${line}\n`);
  if (flags['stop'] === true) return stopServe(setup, write);
  let webhookPort: number | undefined;
  if (flags['port'] !== undefined) {
    const rawPort = flags['port'];
    if (typeof rawPort !== 'string' || rawPort.trim() === '') {
      throw new UsageError('--port is a TCP port number (0 picks a free one)');
    }
    webhookPort = Number(rawPort);
    if (!Number.isInteger(webhookPort) || webhookPort < 0 || webhookPort > 65_535) {
      throw new UsageError('--port is a TCP port number (0 picks a free one)');
    }
  }
  const ownerId = `serve:${process.pid}`;
  const engine = createEngine(deps, setup, {
    ownerId,
    allow: await allowFlag(flags),
    onEvent: (runId, event) => {
      if (event.type === 'node.finished' || event.type === 'run.finished') {
        const line = describeEvent(event);
        if (line) write(`[${runId}] ${line.trim()}`);
      }
    },
    onNotice: (runId, message) => write(`[${runId}] … ${message}`),
  });
  const armed = armedStore(setup);
  const entries = await armed.list(deps.projectRoot);
  const scheduler = new L.LoomScheduler({
    engine,
    library: setup.library,
    runs: setup.runs,
    armed,
    projectRoot: deps.projectRoot,
    stateRoot: setup.stateRoot,
    ownerId,
    cron: await cronPort(),
    kanban: kanbanPort(deps.projectRoot),
    ...(webhookPort !== undefined ? { webhookPort } : {}),
    onNotice: (message) => write(`loom serve: ${message}`),
    onRunStarted: (runId, trigger) => write(`[${runId}] ▶ started by ${trigger}`),
  });
  write(
    entries.length
      ? `loom serve: ${entries.length} armed trigger(s): ${entries.map((e) => `${e.ref}#${e.trigger}`).join(', ')}`
      : 'loom serve: no armed triggers yet (wstack loom arm <pipeline>); watching for new ones',
  );
  const ac = new AbortController();
  const onSigint = () => {
    write('loom serve: stopping; runs in progress pause and resume on the next serve');
    ac.abort();
  };
  process.once('SIGINT', onSigint);
  // `serve --stop` (the WebUI's Stop) asks through a file: a signal cannot reach
  // this process on every platform, and the file outlives a reconnect.
  const control = serveControlFile(setup.stateRoot);
  const startedAt = Date.now();
  await fsp.rm(control, { force: true }).catch(() => undefined);
  const poll = setInterval(() => {
    void fsp
      .readFile(control, 'utf8')
      .then((text) => {
        const body = JSON.parse(text) as { at?: number; pid?: number };
        if ((body.pid === undefined || body.pid === process.pid) && (body.at ?? 0) >= startedAt) {
          write('loom serve: stop requested');
          ac.abort();
          void fsp.rm(control, { force: true }).catch(() => undefined);
        }
      })
      .catch(() => undefined);
  }, 1_000);
  poll.unref?.();
  try {
    await scheduler.serve(ac.signal);
    return 0;
  } finally {
    clearInterval(poll);
    process.removeListener('SIGINT', onSigint);
  }
}
