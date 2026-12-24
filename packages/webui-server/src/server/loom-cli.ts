import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  buildChildEnv,
  installedCliExecutable,
  isStandaloneBinary,
  standaloneMain,
} from '@wrongstack/core/utils';

/** Finding the WrongStack CLI that runs this project's Loom pipelines. */

export interface CliCommand {
  command: string;
  prefix: string[];
}

export type CliResolution = { cli: CliCommand } | { reason: string };

function ownVersion(): string {
  const stamped = (globalThis as Record<symbol, { version?: string } | undefined>)[
    Symbol.for('wrongstack.standalone-build')
  ]?.version;
  if (stamped) return stamped;
  const req = createRequire(import.meta.url);
  for (const rel of ['../../package.json', '../package.json']) {
    try {
      const pkg = req(rel) as { version?: unknown };
      if (typeof pkg.version === 'string') return pkg.version;
    } catch {
      // next
    }
  }
  return 'dev';
}

/** Where the WrongStack CLI of this install is. Never a bare `wstack` from PATH. */
export function locateCli(
  globalRoot: string,
  env: NodeJS.ProcessEnv = process.env,
  entry: string | undefined = process.argv[1],
): CliCommand | null {
  const override = env['WRONGSTACK_LOOM_WSTACK']?.trim();
  if (override) {
    return /\.(m?js|ts)$/i.test(override)
      ? { command: process.execPath, prefix: [override] }
      : { command: override, prefix: [] };
  }
  if (isStandaloneBinary(entry)) {
    if (standaloneMain(entry) === 'cli') return { command: process.execPath, prefix: [] };
    const installed = installedCliExecutable(globalRoot);
    return installed ? { command: installed, prefix: [] } : null;
  }
  if (entry && /[\\/](cli|wrongstack)[\\/]dist[\\/][^\\/]+\.js$/.test(entry)) {
    return { command: process.execPath, prefix: [entry] };
  }
  return null;
}

let resolved: Promise<CliResolution> | undefined;
/** When a failed lookup may run again; 0 while the CLI is found or being looked up. */
let retryAt = 0;
const CLI_RETRY_MS = 30_000;

/**
 * The CLI, checked with `--version` (never a `loom` probe: an older CLI
 * would take `loom …` as a prompt and start an agent). It must be this
 * build's version, which is the one that knows `wstack loom`.
 *
 * A found CLI is kept. A failure is only kept for a short time: its reason
 * asks the user to install or update the CLI, and a probe can time out.
 */
export function resolveCli(globalRoot: string): Promise<CliResolution> {
  if (retryAt > 0 && Date.now() >= retryAt) {
    resolved = undefined;
    retryAt = 0;
  }
  if (resolved) return resolved;
  const lookup = findCli(globalRoot);
  resolved = lookup;
  void lookup.then((result) => {
    if ('reason' in result) retryAt = Date.now() + CLI_RETRY_MS;
  });
  return lookup;
}

async function findCli(globalRoot: string): Promise<CliResolution> {
  const cli = locateCli(globalRoot);
  if (!cli) {
    return {
      reason:
        'No WrongStack CLI was found for this install; install the CLI (wstack) to run Loom pipelines here.',
    };
  }
  const output = await new Promise<string>((resolve) => {
    execFile(
      cli.command,
      [...cli.prefix, '--version'],
      { timeout: 15_000, windowsHide: true, env: buildChildEnv() },
      (_err, stdout) => resolve(String(stdout ?? '')),
    );
  });
  const version = /WrongStack (\S+)/.exec(output)?.[1];
  const mine = ownVersion();
  if (!version) return { reason: `The WrongStack CLI at ${cli.command} did not report a version` };
  if (mine !== 'dev' && version !== mine && !process.env['WRONGSTACK_LOOM_WSTACK']) {
    return {
      reason: `The WrongStack CLI is ${version}, this app is ${mine}; update the CLI to run Loom pipelines here.`,
    };
  }
  return { cli };
}
