/**
 * `wstack up` — single-command personal WrongStack AI server.
 *
 * Brings up WrongStack's local personal control plane in one step:
 *   - HQ control plane (`http://127.0.0.1:3848` by default, skip with `--no-hq`)
 *   - WebUI + workspace API server (`http://127.0.0.1:3847` by default)
 *
 * Subcommands:
 *   wstack up [start] [--host <host>] [--port <n>] [--hq-port <n>] [--no-hq] [--no-open] [--json]
 *   wstack up status  [--host <host>] [--port <n>] [--hq-port <n>] [--no-hq] [--json]
 *
 * @module subcommands/handlers/up
 */
import { toErrorMessage } from '@wrongstack/core/utils';
import type { SubcommandDeps, SubcommandHandler } from '../contracts.js';

export const DEFAULT_UP_HOST = '127.0.0.1';
export const DEFAULT_UP_WEBUI_PORT = 3847;
export const DEFAULT_UP_HQ_PORT = 3848;

export type UpAction = 'start' | 'status' | 'help';

export interface UpParsedArgs {
  action: UpAction;
  host: string;
  port: number;
  hqPort: number;
  withHq: boolean;
  open: boolean;
  json: boolean;
}

export interface UpServiceInstance {
  readonly name: string;
  readonly url: string;
  stop(): Promise<void>;
}

export interface UpHealthProbeResult {
  name: string;
  url: string;
  healthy: boolean;
  statusCode?: number | undefined;
  error?: string | undefined;
}

/** Injectable service host so `wstack up` is 100% unit-testable without binding ports. */
export interface UpServiceHost {
  startHq(opts: { host: string; port: number }): Promise<UpServiceInstance>;
  startWebui(opts: {
    host: string;
    port: number;
    open: boolean;
    cwd: string;
  }): Promise<UpServiceInstance>;
  probeHealth(name: string, url: string, timeoutMs?: number): Promise<UpHealthProbeResult>;
  waitForShutdown(): Promise<void>;
}

function parsePortValue(raw: unknown, fallback: number, flagName: string): number {
  if (raw === undefined || raw === false) return fallback;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isInteger(num) || num < 0 || num > 65535) {
    throw new RangeError(
      `${flagName} must be an integer between 0 and 65535, got "${String(raw)}"`,
    );
  }
  return num;
}

function readFlagValue(
  args: readonly string[],
  flags: Record<string, unknown>,
  key: string,
): unknown {
  if (flags[key] !== undefined) return flags[key];
  const prefix = `--${key}=`;
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === `--${key}` && i + 1 < args.length) return args[i + 1];
    if (token?.startsWith(prefix)) return token.slice(prefix.length);
  }
  return undefined;
}

/** `host` as it stands in a URL: an IPv6 address needs brackets. */
function urlHost(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

function hasBoolFlag(
  args: readonly string[],
  flags: Record<string, unknown>,
  key: string,
): boolean {
  return flags[key] === true || args.includes(`--${key}`);
}

const VALUE_FLAGS = new Set(['--host', '--port', '--hq-port']);

function findFirstPositional(args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (VALUE_FLAGS.has(token)) {
      i += 1;
      continue;
    }
    if (token.startsWith('-')) continue;
    return token;
  }
  return undefined;
}

export function parseUpArgs(
  args: readonly string[],
  flags: Record<string, unknown> = {},
): UpParsedArgs {
  const firstPositional = findFirstPositional(args);
  let action: UpAction = 'start';
  if (hasBoolFlag(args, flags, 'help') || firstPositional === 'help') {
    action = 'help';
  } else if (firstPositional === 'status') {
    action = 'status';
  } else if (firstPositional && firstPositional !== 'start') {
    throw new Error(`Unknown subcommand "wstack up ${firstPositional}". Use "start" or "status".`);
  }

  const hostRaw = readFlagValue(args, flags, 'host');
  const host = typeof hostRaw === 'string' && hostRaw.trim() ? hostRaw.trim() : DEFAULT_UP_HOST;
  const port = parsePortValue(readFlagValue(args, flags, 'port'), DEFAULT_UP_WEBUI_PORT, '--port');
  const hqPort = parsePortValue(
    readFlagValue(args, flags, 'hq-port'),
    DEFAULT_UP_HQ_PORT,
    '--hq-port',
  );
  const withHq = !hasBoolFlag(args, flags, 'no-hq') && flags['hq'] !== false;
  const json = hasBoolFlag(args, flags, 'json');
  const open = !json && !hasBoolFlag(args, flags, 'no-open') && flags['open'] !== false;

  return { action, host, port, hqPort, withHq, open, json };
}

function defaultWaitForShutdown(): Promise<void> {
  return new Promise<void>((resolve) => {
    const done = () => {
      process.off('SIGINT', done);
      process.off('SIGTERM', done);
      resolve();
    };
    process.on('SIGINT', done);
    process.on('SIGTERM', done);
  });
}

async function defaultProbeHealth(
  name: string,
  url: string,
  timeoutMs = 1_500,
): Promise<UpHealthProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    return {
      name,
      url,
      healthy: res.ok,
      statusCode: res.status,
    };
  } catch (err) {
    return {
      name,
      url,
      healthy: false,
      error: toErrorMessage(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function createDefaultUpHost(): UpServiceHost {
  return {
    async startHq({ host, port }) {
      const { startHqServer } = await import('../../hq-server.js');
      const handle = await startHqServer({ host, port });
      const scheme = handle.tls ? 'https' : 'http';
      return {
        name: 'hq',
        url:
          handle.firstRunSetup?.browserUrl ?? `${scheme}://${urlHost(handle.host)}:${handle.port}`,
        async stop() {
          await handle.close();
        },
      };
    },
    async startWebui({ host, port, open }) {
      const { startWebUI } = await import('@wrongstack/webui-server');
      const started = await startWebUI({
        wsHost: host,
        httpPort: port,
        open,
      });
      return {
        name: 'webui',
        url: `http://${urlHost(host)}:${started.httpPort}`,
        async stop() {
          // Standalone WebUI installs its own signal teardown; nothing extra required here.
        },
      };
    },
    probeHealth: defaultProbeHealth,
    waitForShutdown: defaultWaitForShutdown,
  };
}

function printUpHelp(deps: SubcommandDeps): void {
  deps.renderer.write(
    [
      'Usage: wstack up [start|status] [options]',
      '',
      'Start WrongStack personal AI server (HQ control plane + WebUI workspace) in one command.',
      '',
      'Subcommands:',
      '  start             Start HQ + WebUI (default)',
      '  status            Probe local WebUI and HQ health endpoints',
      '',
      'Options:',
      `  --host <host>     Bind/probe host (default: ${DEFAULT_UP_HOST})`,
      `  --port <n>        WebUI HTTP port (default: ${DEFAULT_UP_WEBUI_PORT})`,
      `  --hq-port <n>     HQ control-plane port (default: ${DEFAULT_UP_HQ_PORT})`,
      '  --no-hq           Start WebUI without the HQ control plane',
      '  --no-open         Do not open the browser automatically',
      '  --json            Emit machine-readable JSON output',
      '  --help            Show this help message',
      '',
    ].join('\n'),
  );
}

export async function runUpCommand(
  args: readonly string[],
  deps: SubcommandDeps,
  hostImpl: UpServiceHost = createDefaultUpHost(),
): Promise<number> {
  let parsed: UpParsedArgs;
  try {
    parsed = parseUpArgs(args, deps.flags ?? {});
  } catch (err) {
    deps.renderer.writeError(`wstack up: ${toErrorMessage(err)}\n`);
    return 2;
  }

  if (parsed.action === 'help') {
    printUpHelp(deps);
    return 0;
  }

  if (parsed.action === 'status') {
    const host = urlHost(parsed.host);
    const probes: Promise<UpHealthProbeResult>[] = [
      hostImpl.probeHealth('webui', `http://${host}:${parsed.port}/api/health`),
    ];
    if (parsed.withHq) {
      probes.push(hostImpl.probeHealth('hq', `http://${host}:${parsed.hqPort}/health`));
    }
    const services = await Promise.all(probes);
    const healthyCount = services.filter((s) => s.healthy).length;
    const ok = healthyCount > 0;
    if (parsed.json) {
      deps.renderer.write(`${JSON.stringify({ ok, services })}\n`);
    } else {
      for (const svc of services) {
        const badge = svc.healthy ? 'UP' : 'DOWN';
        const detail = svc.statusCode
          ? ` (HTTP ${svc.statusCode})`
          : svc.error
            ? ` (${svc.error})`
            : '';
        deps.renderer.write(`  ${svc.name.padEnd(6)} ${badge.padEnd(4)}  ${svc.url}${detail}\n`);
      }
    }
    return ok ? 0 : 1;
  }

  const started: UpServiceInstance[] = [];
  const stopAll = async (): Promise<void> => {
    for (const svc of [...started].reverse()) {
      await svc.stop().catch(() => undefined);
    }
  };

  try {
    if (parsed.withHq) {
      started.push(await hostImpl.startHq({ host: parsed.host, port: parsed.hqPort }));
    }
    started.push(
      await hostImpl.startWebui({
        host: parsed.host,
        port: parsed.port,
        open: parsed.open,
        cwd: deps.cwd,
      }),
    );
  } catch (err) {
    await stopAll();
    deps.renderer.writeError(`wstack up: failed to start: ${toErrorMessage(err)}\n`);
    return 1;
  }

  if (parsed.json) {
    deps.renderer.write(
      `${JSON.stringify({
        ok: true,
        pid: process.pid,
        cwd: deps.cwd,
        services: started.map((s) => ({ name: s.name, url: s.url })),
      })}\n`,
    );
  } else {
    deps.renderer.write('WrongStack personal server is up:\n');
    for (const svc of started) {
      deps.renderer.write(`  ${svc.name.padEnd(6)} ${svc.url}\n`);
    }
    deps.renderer.write('Press Ctrl+C to stop.\n');
  }

  await hostImpl.waitForShutdown();
  await stopAll();
  return 0;
}

export const upCmd: SubcommandHandler = (args, deps) => runUpCommand(args, deps);
